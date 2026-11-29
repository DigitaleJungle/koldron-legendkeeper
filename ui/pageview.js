// A downloaded LegendKeeper page drawn as the reader draws it in a narrow window: its tags and aliases, its first tab's
// text, then its properties. Links to other pages show as text (the reader opens them); a map, timeline or board tab
// says to open the page. Used by the search preview and the NPC and location tab.
import { call } from "./koldron.js";
import { indexFile, pageFile, readJson, treeFile } from "./sync.js";
import { buildTree } from "./tree.js";
import { select } from "./collection.js";
import { render } from "./blocks.js";
import { imageUrl } from "./images.js";

const byRank = (a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : 0);
// LegendKeeper's built-in Tags and Aliases properties come as placeholders the API can't fill (as in the reader).
const BUILT_IN = ["tags", "aliases"];
const KINDS = { map: "a map", time: "a timeline", board: "a board" };

export function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** The campaign's tree and links, read once per campaign while the page is open. */
const worlds = new Map();
export function world(campaign) {
  if (!worlds.has(campaign)) {
    worlds.set(
      campaign,
      Promise.all([readJson(call, treeFile(campaign)), readJson(call, indexFile(campaign))]).then(([items, index]) => ({
        tree: buildTree(items ?? []),
        links: index ? Object.fromEntries(Object.entries(index).map(([id, e]) => [id, e.links ?? []])) : null,
      })),
    );
  }
  return worlds.get(campaign);
}

/** The page's nodes, or null when it isn't downloaded. */
export async function drawPage(campaign, id) {
  const [page, { tree, links }] = await Promise.all([readJson(call, pageFile(campaign, id)).catch(() => null), world(campaign).catch(() => ({ tree: buildTree([]), links: null }))]);
  if (!page) return null;

  const ctxBlocks = {
    names: new Map([...tree.byId.values()].map((i) => [i.id, i.name])),
    pageLink: (_id, label) => h("span", { className: "mention", textContent: label }),
    webLink: (text, url) => (text === url ? h("span", { className: "address", textContent: url }) : h("span", {}, text, h("span", { className: "address", textContent: ` (${url})` }))),
    collection: (filter) => select(tree, filter, id, links),
    image: (url) => imageUrl(call, campaign, url),
  };
  const r = page.resource;
  const doc = [...(r.documents ?? [])].sort(byRank)[0];
  const blocks = doc && page.blocks?.[doc.id]?.blocks;
  const text = !doc || doc.type === "blank" || (blocks && !blocks.length) ? [h("p", { className: "muted", textContent: "This page has no text." })]
    : blocks ? render(blocks, ctxBlocks)
    : [h("p", { className: "not-shown", textContent: `${doc.name ?? "This tab"} is ${KINDS[doc.type] ?? "a tab the preview doesn't show"}: open the page to see it.` })];
  const properties = (r.properties ?? []).filter((p) => !(p.kind === "unsupported" && BUILT_IN.includes((p.title ?? "").trim().toLowerCase())));

  return [
    r.tags?.length || r.aliases?.length
      ? h("div", { className: "names" }, r.tags?.length ? h("ul", { className: "tags" }, ...r.tags.map((t) => h("li", { textContent: t }))) : null, r.aliases?.length ? h("p", { className: "muted", textContent: `Also known as ${r.aliases.join(", ")}` }) : null)
      : null,
    h("article", { className: `page${doc?.isHidden || r.isHidden ? " hatched" : ""}` }, ...text),
    properties.length ? h("aside", { className: "panel", ariaLabel: "Properties" }, ...render(properties, ctxBlocks)) : null,
  ].filter(Boolean);
}
