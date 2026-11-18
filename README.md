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
| Reader screen (tree, tabs, blocks, maps, timelines, boards) | `library` tab with `"sidebar": true` (page tree in the side column), state = page id + tab |
| Lore in global search (Rust FTS5) | `search.setEntries` + `preview` page |
| Svelte views and pure helpers (`tree`, `maps`, `timeline`, `calendar`, `boards`, `highlights`, `icons`, with tests) | plain JS modules, tests kept (Vitest) |

## Open points (needs a Koldron core hook or a decision)

- Per campaign: addon pages don't know Koldron's campaigns (only the background page hears the open campaign id), so keys are per world, not per campaign, unless a core hook is added.
- Home card of pinned pages: Koldron has no Home contribution point.
- Open in LegendKeeper ↗: no addon call opens an external link.
- Player display / GM-secret stripping: no addon hook; left out.
