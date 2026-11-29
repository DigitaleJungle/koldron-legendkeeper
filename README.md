# LegendKeeper addon for DM's Koldron

Reads a LegendKeeper world through LegendKeeper's official v3 REST API (GET only) and shows it in Koldron. Ported from DM Companion's LegendKeeper reader (`src-tauri/src/commands/legendkeeper.rs`, `src/lib/views/legendkeeper/`).

Install: this folder is `addons/legendkeeper/` in Koldron's data folder (see Koldron's `addons/addons.md`).

## Port plan

| DM Companion | In this addon |
|---|---|
| API key per campaign in the keychain | `secrets.set` |
| Rust client, sync, cancel, progress (`legendkeeper.rs`) | JS over `net.fetch` (`www.legendkeeper.com/api/v3/`), in a worker |
| Pages, tree, links, calendars cached in the campaign folder | `storage.putFile` / `storage.getFile` (one file per page) |
| Pictures and map images kept for offline | `storage.putFile`, shown as `blob:` URLs |
| Map tiles (`tiles.legendkeeper.com`) | `net.fetch` to `blob:` (the page's CSP blocks remote images) |
| Settings → Integrations → LegendKeeper | `settings` panel, section `integrations` |
| Reader screen (tree, tabs, blocks, maps, timelines, boards) | `campaign` screen in the campaign sidebar with `"sidebar": true` (page tree in the side column), state = page id + tab |
| Lore in global search (Rust FTS5) | `search.setEntries` + `preview` page |
| Svelte views and pure helpers (`tree`, `maps`, `timeline`, `calendar`, `boards`, `highlights`, `icons`, with tests) | plain JS modules, tests kept (Vitest) |

## Koldron hooks used

- Per campaign: `campaigns.list` (`campaigns:read`) lists the campaigns in the Integrations panel; each campaign's key is the secret `key-<campaignId>`.
- The reader: manifest `campaign`, a screen in every campaign's sidebar with LegendKeeper's mark as its icon (`ui/legendkeeper.svg`); its context says which campaign.
- Home widget of pinned pages: manifest `home`, context `{ campaign, width }`; a tile opens its page in the reader with `ui.openCampaignScreen(campaign, state)` (Koldron 0.7.7).
- A LegendKeeper tab in the editor of Koldron's NPCs and locations: manifest `world` with LegendKeeper's mark as its icon, context `{ campaign, kind, id, name }`; links one page to the entry (kept in storage as `links[campaign]["npc:<id>"]`), shows it as the search preview does, and opens it in the reader with `ui.openCampaignScreen`; photo-up on a picture of the page makes it the NPC's portrait or adds it to the location's images, and map-up makes the page's first map the location's map, with `world.setPicture` (`world:write`) (Koldron 0.10.9; the mark as its icon and the pictures 0.10.10).
- Open in LegendKeeper ↗: `ui.openExternal` (`links:app.legendkeeper.com`).
- GM secrets and hidden pages are shown (with an Admin key). Koldron has no player display, so nothing is stripped.
