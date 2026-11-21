# LegendKeeper addon: implementation plan

Port of DM Companion's LegendKeeper reader to a Koldron addon. Reference code (read only): DM Companion's `src-tauri/src/commands/legendkeeper.rs` and `src/lib/views/legendkeeper/`, and section 05 of its `SPEC.md`.

Ground rules:
- LegendKeeper is read-only: only GET requests to `https://www.legendkeeper.com/api/v3/`.
- Keys only in the keychain (`secrets.*`), never in `storage.*` or a message.
- Plain JS modules, no build step, like `ddb-sync` and `local-pdfs`. Pure logic in modules with Vitest tests (`npx vitest run` in the Koldron repo against this folder, as the other addons do).
- Every view handles empty, loading and error states. Follow the app's theme (`?theme=`) and Animations (`?motion=`).

## Phase 1: Settings → Integrations → LegendKeeper

Manifest: `"settings": { "section": "integrations", "entry": "ui/integrations.html" }`.

The panel, headed **LegendKeeper** (no on/off switch: Settings → Addons already disables the addon):
- One line on where a key comes from: LegendKeeper → Project Settings → Developers → API Keys. It needs a paid LegendKeeper plan. The key's role decides what's read: Admin also reads hidden pages and GM secrets, Member doesn't.
- One row per active campaign (`campaigns.list`): the campaign's name, its linked world, and the key.
  - **No key:** a password field for the key.
  - **Key saved:** "Saved in the system keychain", with **Replace** (the field again, with Cancel) and **Remove** ("Removed when you save", with Undo).
  - **Key saved but missing from the keychain:** "Key missing", with the field.
- No campaigns: "No campaigns yet."

Saving follows Koldron's Settings dialog, like the DriveThruRPG panel. A change calls `ui.setUnsaved(true)`. On the `settings` event:
- **save:** for each new key, `GET projects` with `Authorization: Bearer <key>`. The first project is the world: keep its id and name. Then `secrets.set("key-<campaignId>", key)`, and save the world in `storage` under `worlds[campaignId] = { projectId, name, syncedAt: null, homeId: null }`. A key for another world than before clears that campaign's cache. For a removed key, `secrets.delete`, drop the world, and delete the campaign's cached files. Answer `ui.settingsDone(id, null)`, or the first error, with the campaign's name.
- **discard:** throw away the edits and answer `ui.settingsDone(id, null)`.
- Error texts as DM Companion's `status_error`: 401 key not accepted, 402 needs a paid plan, 403 the role can't read this, other errors "LegendKeeper answered with error …". `net.fetch` puts the status in its error message, so read it from there.

Module `ui/api.js`: `get(key, path, query)` and `all(key, path, onProgress)`, which follows `nextCursor` with `limit=100`.
- `net.fetch` refuses an error status, so the `Retry-After` header of a 429 can't be read. On a 429, wait 10, then 30, then 60 seconds, and give up with "LegendKeeper is busy. Try again in a few minutes."
- Tests use a mocked `call`.

Storage layout. `storage.set` holds `{ worlds: { [campaignId]: World }, pins: { [campaignId]: [pageId] }, lastPage: { [campaignId]: pageId } }`. Files (`storage.putFile`, names are ASCII without folders):
- `<campaignId>.tree.json`, `<campaignId>.calendars.json`, and `<campaignId>.index.json` (per page: `updatedAt`, which map/timeline/board tabs have data, and its links, for backlinks)
- `<campaignId>.page.<pageId>.json`: one per page, with the resource, blocks, maps, timelines and boards, as DM Companion's `Page`
- `<campaignId>.img.<hash>.<ext>`: pictures and map images kept for offline use

Known limit: Koldron doesn't tell addons when a campaign is deleted, so its key and cache stay. The panel shows only active campaigns. Cleaning up orphans automatically would also hit archived campaigns, so it isn't done.

Done when: a key can be added, replaced and removed per campaign, survives a restart, is checked with LegendKeeper on Save, and a bad key shows the right error in the dialog.

## Phase 2: Sync

Module `ui/sync.js` (done, 0.3.0), called from the reader's page. No worker: the sync spends its time waiting on `net.fetch`, which doesn't block the app.
- Port of `sync`: `GET projects/<id>` (name, `homeResourceId`), then `/calendars`, then all `/resources` without templates. Fetch only pages whose `updatedAt` changed, or that are missing a map, timeline or board tab (compared against the index, not the page files). Save each page at once and the index every 25 pages, delete pages that are gone, write the tree, and set `syncedAt`.
- Also `fetch_blocks`, `fetch_maps`, `fetch_timelines` and `fetch_boards`, with the same endpoints as the Rust code.
- Port of `check_page`: one request when a page opens. If the page changed, download it again.
- Progress (stage, done, total) and Cancel. A cancelled or failed sync keeps the pages it got.
- Tests: change detection, template filtering, links, a full sync and a cancelled one against a fake LegendKeeper, and `checkPage`. Page pictures move to Phase 3, where they're shown.

## Phase 3: Reader (campaign screen)

LegendKeeper is campaign based: the reader is a screen in the campaign's sidebar (Koldron's `campaign` manifest entry, added to the core in Koldron 0.7.3 for this), not a Library tab.

Manifest: `"campaign": { "label": "LegendKeeper", "icon": "world", "entry": "ui/reader.html", "sidebar": true }`.
- The campaign comes from the page's context. The sidebar item shows only in campaigns with a key: the manifest's `"visible": false` hides it everywhere, and the Integrations panel shows or hides it per campaign (`campaign.setVisible`, Koldron 0.7.4) when it opens and after Save. Reached anyway (an old address), Koldron goes to the campaign's Home.
- State (`ui.navigate`): `p=<pageId>&t=<tabId>`. Without a page: the last page read, else the world's home page, else the first top-level page.
- Koldron's campaign header has the button that hides the page tree (`sidebar: true`).
- Side column: a filter and the page tree. Port `tree.js` and `PageTree`.
- Header: title (with "Hidden" when it is), breadcrumb, tabs, Refresh (its arrow offers Select pages to refresh… and Refresh all) with progress in the notification and Cancel; when it last synced shows at the top of the arrow's menu, "Offline" while offline, and **Open in LegendKeeper ↗** (`ui.openExternal`, an `app.legendkeeper.com` address).
- Page body: port `Blocks.svelte` to DOM rendering of text, headings, lists, tables, callouts, columns, images, infoboxes and key-value blocks. Hidden content and GM secrets are shown, marked hatched as in DM Companion. Anything else says it can't be shown here, with Open in LegendKeeper.
- Side panel: tags, aliases and properties.
- Images: `net.fetch` from `assets.legendkeeper.com`, kept with `storage.putFile`, shown as `blob:` URLs (the page's CSP blocks remote images).
- Web links: links into LegendKeeper open in the browser; others show their address next to the text, as an addon can only open hosts its manifest names (`links:<host>`).
- When the world was synced shows at the top of the Refresh arrow's menu (Koldron has no hover tooltips).

Sub-phases, each one shippable:
1. Tree, text pages, side panel. (done, 0.4.0)
2. Map tabs: port `maps.js`, `MapView` and `icons.js` with the icon mapping. Tiles from `tiles.legendkeeper.com` via `net.fetch` and `blob:`; offline, the kept full image. (done, 0.5.0: Leaflet and the Tabler font vendored in `ui/vendor/`; a map tab hides the properties panel; a map image over 50 MB isn't kept offline, `storage.putFile`'s limit; where each map was left is saved in `mapViews`.)
3. Timeline tabs: list, lanes, calendar. Port `timeline.js` and `calendar.js` with their tests. (done, 0.7.0: the view picked is saved as `timelineView`; no hover titles, as Koldron uses none: a lane item's date is read out to screen readers instead.)
4. Board tabs: board and image grid. Port `boards.js`. (done, 0.8.0: a board tab gets the whole width, like a map; images LegendKeeper hosts are kept and shown, others can't be (the page's policy blocks remote images) and stay empty; the view picked is saved as `boardView`.)

Icons: DM Companion uses Tabler Icons. Copy the subset the reader needs into `ui/vendor/`, with its MIT license noted in `LICENSE.md`.

## Phase 4: Search (done, 0.9.0)

Manifest: `"preview": "ui/preview.html"`, permission `search`. Uses Koldron 0.7.5's `campaign` field on search entries: an entry of a campaign is found like that campaign's characters and opens in the reader there.
- One entry per downloaded page per linked campaign: `id` `<campaignId>:<pageId>`, `campaign`, `name` the title, `tags` its tags and aliases, `summary` its first 300 characters of text, `text` all of the page's text (tab names, blocks and properties, map labels, timeline events and dates, board text; secrets included; at most 20,000 characters), and `state` `p=<pageId>`.
- Each campaign keeps its entries in `<campaign>.search.json`, updated by a sync for the pages it downloads (and filled in once for pages downloaded before Phase 4). Publishing reads one file per campaign and sends all at once: after a refresh, after an opened page changed, and after Save in Settings (a removed key's pages leave search).
- Past Koldron's 50,000 entries the rest are left out (a `shortcut:` in `search.js`).
- Preview page: the page's picture, its aliases and its first lines; Koldron's own Open opens it.
- Highlighting search words in the reader (DM Companion's `highlights.js`) needs the query, which Koldron doesn't pass to addons. Left out unless a core hook is added later.

## Phase 5: Home widget (pinned pages) (done, 0.10.0)

Manifest: `"home": { "label": "LegendKeeper", "entry": "ui/home.html" }`.
- Context `{ campaign, width }`. Shows that campaign's pinned pages as picture tiles (the first sidebar image, else the banner, else the first letter), as many per row as the width allows. A click opens the page in the reader with Koldron's `ui.openCampaignScreen(campaign, state)` (hook B, built with this phase).
- Pin and unpin from the reader's header: a bookmark after the page title (filled while pinned), saved in `pins[campaign]`.
- No key for this campaign: one line saying to add one in Settings → Integrations, and the widget sets its height to fit. Not downloaded yet: says to open LegendKeeper. No pins: "No pinned pages." with how to pin one.

## Phase 6: Fog of war, Boards

## Out of scope

- Player display and removing GM secrets: Koldron has no player display.
- Linking encounters or sessions to pages: needs Koldron hooks. Later.

## Order and size

Phase 1 is a small step. Phase 2 is about the size of `legendkeeper.rs` (around 600 lines of logic). Phase 3 is the bulk (about 3,000 lines of Svelte to port). Phases 4 and 5 are small. Bump the addon version (minor) after each phase.
