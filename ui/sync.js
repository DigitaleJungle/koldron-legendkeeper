// Downloading a campaign's LegendKeeper world into the addon's files (port of DM Companion's legendkeeper.rs sync and
// check_page). Files, per campaign:
//   <campaign>.tree.json        every page as listed (templates left out), in LegendKeeper's order
//   <campaign>.calendars.json   the project's calendars, for timelines
//   <campaign>.index.json       per page: when it last changed, which map/timeline/board tabs have their data, and
//                               which pages it links to (for backlinks); a sync compares this, not every page file
//   <campaign>.page.<id>.json   one page: { updatedAt, resource, blocks, maps, timelines, boards }
//   <campaign>.search.json      per page, its entry for Koldron's search (search.js)
// `call` is koldron.js's, passed in so this runs in tests.
import { all, get } from "./api.js";
import { keyName, loadData, updateData } from "./worlds.js";
import { searchEntry, searchFile } from "./search.js";

const INDEX_EVERY = 25; // pages fetched between index saves, so a cancelled sync keeps most of what it got

const str = (v, field) => (typeof v?.[field] === "string" ? v[field] : null);
const docs = (resource) => (Array.isArray(resource?.documents) ? resource.documents : []);
/** The ids of a resource's tabs of one type ("page", "map", "time", "board"). */
export const docsOf = (resource, type) => docs(resource).filter((d) => d.type === type && str(d, "id")).map((d) => d.id);
/** LegendKeeper's ids are letters and digits; anything else can't be a file name here. */
export const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);

export const pageFile = (campaign, id) => `${campaign}.page.${id}.json`;
export const treeFile = (campaign) => `${campaign}.tree.json`;
export const indexFile = (campaign) => `${campaign}.index.json`;
export const calendarsFile = (campaign) => `${campaign}.calendars.json`;

export async function readJson(call, name) {
  const bytes = await call("storage.getFile", name);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // a damaged copy counts as missing and is downloaded again
  }
}

const writeJson = (call, name, value) => call("storage.putFile", name, new TextEncoder().encode(JSON.stringify(value)).buffer);

/** The list without templates: those under the virtual root `templates`, at any depth. */
export function withoutTemplates(items) {
  const parents = new Map(items.filter((i) => str(i, "id") && str(i, "parentId")).map((i) => [i.id, i.parentId]));
  const isTemplate = (id) => {
    // Bounded, so a parent loop in bad data can't hang the sync.
    for (let at = id, n = 0; n <= parents.size; n++) {
      const parent = parents.get(at);
      if (parent === "templates") return true;
      if (parent === undefined) return false;
      at = parent;
    }
    return false;
  };
  return items.filter((i) => str(i, "id") && !isTemplate(i.id));
}

/** The pages a page links to: every resource id in its properties, blocks, map places and timeline events (mentions,
 *  links, collections, places and events that link to a page), except itself. Sorted. */
export function linksOf(page) {
  const out = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    for (const key of ["resourceId", "linkedResourceId"]) if (typeof v[key] === "string") out.add(v[key]);
    // A timeline event links by address: lk://resources/<id>, maybe with /docs/<doc>.
    if (typeof v.uri === "string" && v.uri.startsWith("lk://resources/")) out.add(v.uri.slice("lk://resources/".length).split("/")[0]);
    Object.values(v).forEach(walk);
  };
  walk(page.resource?.properties);
  Object.values(page.blocks ?? {}).forEach(walk);
  Object.values(page.maps ?? {}).forEach((m) => walk(m?.features));
  Object.values(page.timelines ?? {}).forEach((t) => walk(t?.events));
  out.delete(str(page.resource, "id"));
  return [...out].sort();
}

/** What the index keeps of a page. */
export const indexEntry = (page) => ({
  updatedAt: page.updatedAt,
  has: [...Object.keys(page.maps), ...Object.keys(page.timelines), ...Object.keys(page.boards)],
  links: linksOf(page),
});

/** Whether a page as listed must be downloaded: never downloaded, changed since, or one of its map, timeline or
 *  board tabs has no data yet. */
// shortcut: trusts that editing a tab bumps its page's updatedAt; if edits don't show after Refresh, compare each
// tab's updatedAt (as checkPage does) instead. Opening a page, or refreshing it by hand, catches it meanwhile.
export function needsDownload(entry, listed) {
  if (!entry || entry.updatedAt !== str(listed, "updatedAt")) return true;
  return [...docsOf(listed, "map"), ...docsOf(listed, "time"), ...docsOf(listed, "board")].some((d) => !entry.has.includes(d));
}

/** When a resource and each of its tabs last changed: equal stamps mean the downloaded page is current. */
export const stamps = (resource) => JSON.stringify([str(resource, "updatedAt"), ...docs(resource).map((d) => [str(d, "id"), str(d, "updatedAt")])]);

/** A tab this key can't read (hidden, or gone meanwhile) is left out instead of failing the page. */
async function unlessGone(read) {
  try {
    return await read();
  } catch (e) {
    if (e.status === 404) return undefined;
    throw e;
  }
}

/** Everything of one page: the resource and the data of each of its tabs, by tab id. */
async function fetchPage(get1, all1, project, id) {
  const base = `${project}/resources/${id}`;
  const resource = await get1(base);
  const page = { updatedAt: str(resource, "updatedAt"), resource, blocks: {}, maps: {}, timelines: {}, boards: {} };
  for (const doc of docsOf(resource, "page")) page.blocks[doc] = await get1(`${base}/docs/${doc}/blocks`);
  for (const doc of docsOf(resource, "map")) {
    const map = await unlessGone(async () => {
      const document = await get1(`${base}/docs/${doc}`);
      const features = await get1(`${base}/docs/${doc}/features`);
      return { image: document?.mapImage ?? null, features: features?.data ?? [] };
    });
    if (map) page.maps[doc] = map;
  }
  for (const doc of docsOf(resource, "time")) {
    const timeline = await unlessGone(async () => ({ lanes: (await get1(`${base}/docs/${doc}/lanes`))?.data ?? [], events: await all1(`${base}/docs/${doc}/events`) }));
    if (timeline) page.timelines[doc] = timeline;
  }
  for (const doc of docsOf(resource, "board")) {
    const board = await unlessGone(() => get1(`${base}/docs/${doc}/board`));
    if (board) page.boards[doc] = board;
  }
  return page;
}

/** What a sync needs to talk to LegendKeeper for a campaign: its key, world and request helpers. */
async function connection(call, campaign, cancel) {
  const key = await call("secrets.get", keyName(campaign));
  const world = (await loadData(call)).worlds[campaign];
  if (!key || !world) throw new Error("Add this campaign's LegendKeeper API key in Settings → Integrations first.");
  const net = (url, options) => call("net.fetch", url, options);
  const stop = () => {
    if (cancel?.cancelled) throw new Error("The sync was cancelled.");
  };
  return {
    world,
    project: `projects/${world.projectId}`,
    get1: (path) => (stop(), get(net, key, path)),
    all1: (path, onCount) => (stop(), all(net, key, path, onCount)),
  };
}

/** Saves the world's new details on top of the latest saved data (another page may have saved since). */
const saveWorld = (call, campaign, changes) =>
  updateData(call, (data) => {
    if (data.worlds[campaign]) data.worlds[campaign] = { ...data.worlds[campaign], ...changes }; // unless the key was removed meanwhile
  });

/** Downloads the pages that changed since the last sync (every page with `all`), and drops the ones gone from
 *  LegendKeeper. `onProgress` hears `{ stage: "tree" | "pages", done, total }`; setting `cancel.cancelled` stops it at
 *  the next request. A cancelled or failed sync keeps the pages it got. */
export async function syncWorld(call, campaign, { onProgress = () => {}, cancel = null, all: everyPage = false } = {}) {
  const { world, project, get1, all1 } = await connection(call, campaign, cancel);
  const detail = await get1(project);
  const calendars = await get1(`${project}/calendars`);
  await writeJson(call, calendarsFile(campaign), calendars?.data ?? []);
  const items = withoutTemplates(await all1(`${project}/resources`, (n) => onProgress({ stage: "tree", done: n, total: 0 })));

  const index = (await readJson(call, indexFile(campaign))) ?? {};
  const search = (await readJson(call, searchFile(campaign))) ?? {};
  const changed = items.filter((item) => validId(item.id) && (everyPage || needsDownload(index[item.id], item)));
  try {
    for (const [i, item] of changed.entries()) {
      onProgress({ stage: "pages", done: i, total: changed.length });
      // A page deleted since the list was read is skipped; the next sync drops it.
      const page = await unlessGone(() => fetchPage(get1, all1, project, item.id));
      if (!page) continue;
      page.updatedAt = str(item, "updatedAt"); // as listed, which is what the next sync compares
      await writeJson(call, pageFile(campaign, item.id), page);
      index[item.id] = indexEntry(page);
      search[item.id] = searchEntry(campaign, page);
      if ((i + 1) % INDEX_EVERY === 0) await writeJson(call, indexFile(campaign), index);
    }
  } finally {
    await writeJson(call, indexFile(campaign), index);
    await writeJson(call, searchFile(campaign), search);
  }

  // Pages deleted in LegendKeeper go from the files too.
  const kept = new Set(items.map((i) => i.id));
  for (const id of Object.keys(index)) if (!kept.has(id)) delete index[id];
  for (const id of Object.keys(search)) if (!kept.has(id)) delete search[id];
  // Pages downloaded before search entries were kept get theirs now, from the copy already here (once).
  for (const id of Object.keys(index)) {
    if (search[id]) continue;
    const page = await readJson(call, pageFile(campaign, id));
    if (page) search[id] = searchEntry(campaign, page);
  }
  await writeJson(call, indexFile(campaign), index);
  await writeJson(call, searchFile(campaign), search);
  const prefix = `${campaign}.page.`;
  for (const f of await call("storage.listFiles")) {
    const id = f.name.startsWith(prefix) ? f.name.slice(prefix.length, -".json".length) : null;
    if (id !== null && !kept.has(id)) await call("storage.deleteFile", f.name);
  }
  await writeJson(call, treeFile(campaign), items);
  await saveWorld(call, campaign, { name: str(detail, "name") ?? world.name, homeId: str(detail, "homeResourceId"), syncedAt: Date.now() });
}

/** Downloads the pages `ids` again, whatever their dates say; progress and cancelling as in syncWorld. A page gone from
 *  LegendKeeper is skipped (the next sync drops it); a cancelled or failed refresh keeps the pages it got. */
export async function refreshPages(call, campaign, ids, { onProgress = () => {}, cancel = null } = {}) {
  const { project, get1, all1 } = await connection(call, campaign, cancel);
  const index = (await readJson(call, indexFile(campaign))) ?? {};
  const search = (await readJson(call, searchFile(campaign))) ?? {};
  try {
    for (const [i, id] of ids.entries()) {
      onProgress({ stage: "pages", done: i, total: ids.length });
      if (!validId(id)) continue;
      const page = await unlessGone(() => fetchPage(get1, all1, project, id));
      if (!page) continue;
      await writeJson(call, pageFile(campaign, id), page);
      index[id] = indexEntry(page);
      search[id] = searchEntry(campaign, page);
    }
  } finally {
    await writeJson(call, indexFile(campaign), index);
    await writeJson(call, searchFile(campaign), search);
  }
}

/** Asks LegendKeeper for one page (one request) and downloads it again when it or one of its tabs changed since the
 *  downloaded copy, or always with `force`. The new page, or null when it didn't change. */
export async function checkPage(call, campaign, id, { force = false } = {}) {
  if (!validId(id)) throw new Error(`"${id}" is not a LegendKeeper page id.`);
  const { project, get1, all1 } = await connection(call, campaign, null);
  const resource = await get1(`${project}/resources/${id}`);
  const cached = await readJson(call, pageFile(campaign, id));
  const complete = (p) => [["map", p.maps], ["time", p.timelines], ["board", p.boards]].every(([type, data]) => docsOf(resource, type).every((d) => d in (data ?? {})));
  if (!force && cached && stamps(cached.resource) === stamps(resource) && complete(cached)) return null;
  const page = await fetchPage(get1, all1, project, id);
  await writeJson(call, pageFile(campaign, id), page);
  const index = (await readJson(call, indexFile(campaign))) ?? {};
  index[id] = indexEntry(page);
  await writeJson(call, indexFile(campaign), index);
  const search = (await readJson(call, searchFile(campaign))) ?? {};
  search[id] = searchEntry(campaign, page);
  await writeJson(call, searchFile(campaign), search);
  return page;
}
