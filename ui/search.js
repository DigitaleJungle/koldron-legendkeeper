// LegendKeeper pages in Koldron's global search (`search.setEntries`). Each campaign keeps its pages' entries in
// `<campaign>.search.json` (page id → entry), updated by a sync for the pages it downloads; publishing sends every
// linked campaign's entries at once, as Koldron replaces them all. `call` is koldron.js's, passed in for tests.
import { loadData } from "./worlds.js";

const MAX_TEXT = 20_000; // Koldron's limits per entry, in characters
const MAX_SUMMARY = 300;
const MAX_TAGS = 50;
const MAX_TAG = 100;
const MAX_NAME = 500;
const MAX_ENTRIES = 50_000;
// The fields that hold what a reader sees: text runs, titles, keys, names, dates, board text.
const TEXT_FIELDS = new Set(["text", "title", "key", "name", "formattedStart", "formattedEnd"]);

export const searchFile = (campaign) => `${campaign}.search.json`;
const clip = (s, n) => [...s].slice(0, n).join("");

/** All the text of a page, in reading order: its tabs' names, blocks and properties, map labels, timeline events and
 *  board text. Hidden parts and GM secrets too: the DM searches their own world. */
export function pageText(page) {
  const out = [];
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && TEXT_FIELDS.has(k) && x.trim()) out.push(x.trim());
      else if (typeof x === "object") walk(x);
    }
  };
  walk((page.resource?.documents ?? []).map((d) => ({ name: d.name })));
  walk(page.resource?.properties);
  walk(page.blocks);
  Object.values(page.maps ?? {}).forEach((m) => walk(m?.features));
  Object.values(page.timelines ?? {}).forEach((t) => walk(t?.events));
  Object.values(page.boards ?? {}).forEach((b) => walk((b?.shapes ?? []).map((s) => s.props)));
  return out.join(" ").replace(/\s+/g, " ");
}

/** A page's search entry: found by its name, then its tags and aliases, then its text; opens the page in the reader. */
export function searchEntry(campaign, page) {
  const r = page.resource ?? {};
  const text = pageText(page);
  const tags = [...(r.tags ?? []), ...(r.aliases ?? [])].filter((t) => typeof t === "string" && t.trim());
  return {
    id: `${campaign}:${r.id}`,
    name: clip(String(r.name ?? "").trim() || "Untitled", MAX_NAME),
    tags: [...new Set(tags)].slice(0, MAX_TAGS).map((t) => clip(t, MAX_TAG)),
    summary: clip(text, MAX_SUMMARY),
    text: clip(text, MAX_TEXT),
    state: `p=${r.id}`,
    campaign,
  };
}

/** Sends every linked campaign's entries to Koldron's search. A campaign without a world (no key) has none. */
export async function publishSearch(call, readJson) {
  const { worlds } = await loadData(call);
  const entries = [];
  for (const campaign of Object.keys(worlds)) entries.push(...Object.values((await readJson(call, searchFile(campaign))) ?? {}));
  // shortcut: past Koldron's 50,000 entries the rest are left out; split a world's search per campaign screen if a
  // DM ever has that many pages.
  await call("search.setEntries", entries.slice(0, MAX_ENTRIES));
}
