// A LegendKeeper page's blocks as DOM, read-only (port of DM Companion's Blocks.svelte). The blocks are the API's own
// JSON. Secret blocks and hidden parts show hatched: the DM sees them, players never do. What the reader can't show
// says so. `ctx`:
//   names        Map of page id → name, for mentions and page links
//   pageLink     (id, label) → a link to that page in the reader
//   webLink      (text, url) → a web link
//   collection   (filter) → the pages a collection's filter selects, or null when it can't be worked out
//   image        (url) → Promise of a URL the page can show, or null

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const kindName = (kind) => kind.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
const isRow = (row) => row && "key" in row;
const titled = (b) => b.title && !b.isTitleHidden;
const missing = () => h("span", { className: "missing", textContent: "a page that's no longer there" });

function runs(content = [], ctx) {
  return content.map((run) => {
    if ("text" in run) {
      if (run.link) return ctx.webLink(run.text, run.link);
      if (run.code) return h("code", { textContent: run.text });
      const marks = ["bold", "italic", "underline", "strike", "sub", "sup"].filter((m) => run[m]);
      return marks.length ? h("span", { className: marks.join(" "), textContent: run.text }) : document.createTextNode(run.text);
    }
    if ("mention" in run) {
      const id = run.mention.resourceId;
      const label = run.mention.text || run.mention.name || ctx.names.get(id);
      return ctx.names.has(id) ? ctx.pageLink(id, label) : label ? h("span", { className: "missing", textContent: label }) : missing();
    }
    if ("break" in run) return h("br");
    return null;
  });
}

function pageLinks(items = [], ctx) {
  return h("ul", { className: "page-links" }, ...items.map((item) => h("li", {}, ctx.names.has(item.resourceId) ? ctx.pageLink(item.resourceId, ctx.names.get(item.resourceId)) : missing())));
}

function image(url, alt, ctx) {
  const img = h("img", { alt: alt ?? "", loading: "lazy", hidden: true });
  const note = h("p", { className: "not-shown", textContent: "Loading the picture…" });
  ctx.image(url).then(
    (src) => {
      if (!src) return void (note.textContent = "This picture isn't shown here.");
      img.src = src;
      img.hidden = false;
      note.remove();
    },
    () => (note.textContent = "The picture couldn't be loaded."),
  );
  const box = h("div", { className: "picture" }, img, note);
  box.dataset.url = url; // for an action on the picture (the NPC and location tab's)
  return box;
}

/** A titled block: the kinds that can also be page properties. */
function titledBlock(block, ctx) {
  const box = h("div", { className: `titled${block.isHidden ? " hatched hidden-part" : ""}` });
  if (titled(block) || block.isHidden) {
    box.append(h("p", { className: "title", textContent: titled(block) ? block.title : "" }, block.isHidden ? h("span", { className: "sr-only", textContent: " (Hidden)" }) : null));
  }
  const children = block.children ?? [];
  // A collection lists the pages it was given, else those its filter selects (null: a filter it can't work out).
  const filtered = block.kind === "resourceCollection" && !block.items?.length && block.filter ? ctx.collection(block.filter)?.map((p) => ({ resourceId: p.id })) : null;
  if (block.kind === "textField") box.append(...render(children, ctx));
  else if (block.kind === "keyValue") box.append(h("dl", {}, ...(block.rows ?? []).filter(isRow).flatMap((row) => [h("dt", { textContent: row.key }), h("dd", {}, ...runs(row.content, ctx))])));
  else if (block.kind === "image" && block.url) box.append(image(block.url, block.alt, ctx));
  else if (block.kind === "meter") box.append(h("ul", { className: "meter" }, ...(block.items ?? []).map((m) => h("li", { textContent: `${m.name}: ${m.current}${m.max != null ? ` / ${m.max}` : ""}` }))));
  else if (block.kind === "resourceLink" || (block.kind === "resourceCollection" && block.items?.length)) box.append(pageLinks(block.items, ctx));
  else if (filtered) box.append(pageLinks(filtered, ctx));
  else if (block.kind === "embed" && block.url) box.append(h("p", {}, ctx.webLink(block.url, block.url)));
  else {
    // A placeholder is named by its title when no heading above shows it.
    const what = block.kind !== "unsupported" ? kindName(block.kind) : !titled(block) && block.title ? block.title : "This part";
    box.append(h("p", { className: "not-shown", textContent: `${what} isn't shown here.` }));
  }
  return box;
}

/** The blocks as DOM nodes. */
export function render(blocks = [], ctx) {
  return blocks.map((block) => {
    const kids = () => render(block.children ?? [], ctx);
    switch (block.kind) {
      case "paragraph": return h("p", {}, ...runs(block.content, ctx));
      // Page headings sit under the page title (the h1).
      case "heading": return h(`h${Math.min(6, Math.max(2, (block.level ?? 1) + 1))}`, { className: "heading" }, ...runs(block.content, ctx));
      case "quote": return h("blockquote", {}, ...kids());
      case "code": return h("pre", {}, h("code", { textContent: block.text ?? "" }));
      case "rule": return h("hr");
      case "bulletList": return h("ul", {}, ...kids());
      case "taskList": return h("ul", { className: "tasks" }, ...kids());
      case "orderedList": return h("ol", block.start ? { start: block.start } : {}, ...kids());
      case "listItem": return h("li", {}, ...kids());
      case "taskItem": return h("li", {}, h("input", { type: "checkbox", checked: !!block.checked, disabled: true }), ...runs(block.content, ctx));
      case "table": return h("div", { className: "table" }, h("table", {}, h("tbody", {}, ...kids())));
      case "tableRow": return h("tr", {}, ...kids());
      case "tableCell": {
        const cell = h(block.header ? "th" : "td", {}, ...kids());
        if (block.colspan) cell.colSpan = block.colspan;
        if (block.rowspan) cell.rowSpan = block.rowspan;
        return cell;
      }
      case "callout": return h("div", { className: `callout${block.tone === "warning" || block.tone === "error" ? " warning" : ""}` }, ...kids());
      case "expand": return h("details", {}, h("summary", { textContent: block.title ?? "" }), ...kids());
      case "layout": return h("div", { className: "layout" }, ...kids());
      case "layoutColumn": return h("div", { className: "column" }, ...kids());
      case "secret": return h("section", { className: "secret hatched", ariaLabel: "GM secret" }, ...kids());
      case "infobox": return h("aside", { className: "infobox" }, ...render((block.rows ?? []).filter((r) => !isRow(r)), ctx));
      default: return titledBlock(block, ctx);
    }
  });
}
