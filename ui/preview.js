// A LegendKeeper page in Koldron's search preview pane: its picture, its aliases and its first lines. The context
// says which entry (`{ id, state }`, the id being `<campaign>:<page>`); the page is read from the downloaded copy.
import { call, onContext, useTheme } from "./koldron.js";
import { pageFile, readJson } from "./sync.js";
import { searchEntry } from "./search.js";
import { imageUrl, pagePicture } from "./images.js";

const $ = (id) => document.getElementById(id);
let shown = null;

onContext(async (ctx) => {
  const [campaign, id] = String(ctx?.id ?? "").split(":");
  if (!campaign || !id || shown === ctx.id) return;
  shown = ctx.id;
  const page = await readJson(call, pageFile(campaign, id)).catch(() => null);
  if (shown !== ctx.id) return;
  const r = page?.resource ?? {};
  $("aliases").hidden = !r.aliases?.length;
  $("aliases").textContent = r.aliases?.length ? `Also known as ${r.aliases.join(", ")}` : "";
  $("summary").textContent = page ? searchEntry(campaign, page).summary : "";
  $("picture").hidden = true;
  const address = pagePicture(r);
  if (address) {
    const src = await imageUrl(call, campaign, address).catch(() => null); // offline and not kept: no picture
    if (src && shown === ctx.id) Object.assign($("picture"), { src, hidden: false });
  }
});

// The frame is as tall as what it shows; at 0 (nothing to show) it takes no room.
new ResizeObserver(() => call("ui.setHeight", Math.ceil($("preview").getBoundingClientRect().height)).catch(() => {})).observe($("preview"));
useTheme();
