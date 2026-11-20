// A LegendKeeper page in Koldron's search preview pane, drawn as the reader draws it in a narrow window: its tags and
// aliases, its first tab's text, then its properties. The context says which entry (`{ id, state }`, the id being
// `<campaign>:<page>`); the page is read from the downloaded copy. Links to other pages show as text here (Koldron's
// Open opens the page in the reader); a map, timeline or board tab says to open the page.
import { call, onContext, useTheme } from "./koldron.js";
import { indexFile, pageFile, readJson, treeFile } from "./sync.js";
import { buildTree } from "./tree.js";
import { select } from "./collection.js";
import { render } from "./blocks.js";
import { imageUrl } from "./images.js";

const $ = (id) => document.getElementById(id);
const byRank = (a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : 0);
// LegendKeeper's built-in Tags and Aliases properties come as placeholders the API can't fill (as in the reader).
const BUILT_IN = ["tags", "aliases"];
const KINDS = { map: "a map", time: "a timeline", board: "a board" };

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** The campaign's tree and links, read once per campaign while the preview is open. */
const worlds = new Map();
function world(campaign) {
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

let shown = null;
onContext(async (ctx) => {
  const [campaign, id] = String(ctx?.id ?? "").split(":");
  if (!campaign || !id || shown === ctx.id) return;
  shown = ctx.id;
  const [page, { tree, links }] = await Promise.all([readJson(call, pageFile(campaign, id)).catch(() => null), world(campaign).catch(() => ({ tree: buildTree([]), links: null }))]);
  if (shown !== ctx.id) return;
  if (!page) {
    $("preview").replaceChildren(h("p", { className: "muted", textContent: "This page isn't downloaded yet." }));
    return report();
  }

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

  $("preview").replaceChildren(
    r.tags?.length || r.aliases?.length
      ? h("div", { className: "names" }, r.tags?.length ? h("ul", { className: "tags" }, ...r.tags.map((t) => h("li", { textContent: t }))) : null, r.aliases?.length ? h("p", { className: "muted", textContent: `Also known as ${r.aliases.join(", ")}` }) : null)
      : null,
    h("article", { className: `page${doc?.isHidden || r.isHidden ? " hatched" : ""}` }, ...text),
    properties.length ? h("aside", { className: "panel", ariaLabel: "Properties" }, ...render(properties, ctxBlocks)) : null,
  );
  report();
});

// The frame is as tall as what it shows (Koldron's preview pane scrolls; it allows at most 4000 pixels). Told after
// every drawing too: a frame next to 0 tall is out of sight, and the browser runs no resize observers in it.
const report = () => call("ui.setHeight", Math.ceil($("preview").getBoundingClientRect().height)).catch(() => {});
new ResizeObserver(report).observe($("preview"));
useTheme();
