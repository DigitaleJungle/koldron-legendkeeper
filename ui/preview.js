// A LegendKeeper page in Koldron's search preview pane (drawn by pageview.js). The context says which entry
// (`{ id, state }`, the id being `<campaign>:<page>`); the page is read from the downloaded copy. Koldron's Open opens
// the page in the reader.
import { call, onContext, useTheme } from "./koldron.js";
import { drawPage, h } from "./pageview.js";

const $ = (id) => document.getElementById(id);

let shown = null;
onContext(async (ctx) => {
  const [campaign, id] = String(ctx?.id ?? "").split(":");
  if (!campaign || !id || shown === ctx.id) return;
  shown = ctx.id;
  const nodes = await drawPage(campaign, id);
  if (shown !== ctx.id) return;
  $("preview").replaceChildren(...(nodes ?? [h("p", { className: "muted", textContent: "This page isn't downloaded yet." })]));
  report();
});

// The frame is as tall as what it shows (Koldron's preview pane scrolls; it allows at most 4000 pixels). Told after
// every drawing too: a frame next to 0 tall is out of sight, and the browser runs no resize observers in it.
const report = () => call("ui.setHeight", Math.ceil($("preview").getBoundingClientRect().height)).catch(() => {});
new ResizeObserver(report).observe($("preview"));
useTheme();
