// The LegendKeeper widget on a campaign's Home (Koldron's `home` page): under LegendKeeper's mark and the world's name, the campaign's pinned pages (pinned in the
// reader's header) as picture tiles, each opening its page in the reader (`ui.openCampaignScreen`). The context says
// which campaign and the widget's width; only pages still in the downloaded world are listed.
import { call, onContext, useTheme } from "./koldron.js";
import { keyName, loadData } from "./worlds.js";
import { pageFile, readJson, treeFile } from "./sync.js";
import { imageUrl, pagePicture } from "./images.js";

const $ = (id) => document.getElementById(id);

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

function say(text, role = "status") {
  $("pins").hidden = true;
  $("message").hidden = false;
  $("message").textContent = text;
  $("message").setAttribute("role", role);
}

/** One tile: the page's picture (its first letter until, or without, one), its name over it on hover or focus. */
function tile(campaign, id, name) {
  const initial = h("span", { className: "initial", ariaHidden: "true", textContent: name.trim().charAt(0).toUpperCase() });
  const a = h("a", { href: "#", className: "tile", ariaLabel: name }, initial, h("span", { className: "overlay", ariaHidden: "true", textContent: name }));
  a.onclick = (e) => {
    e.preventDefault();
    call("ui.openCampaignScreen", campaign, `p=${id}`).catch((err) => call("ui.notify", `Couldn't open the page. ${err.message}`).catch(() => {}));
  };
  // The picture as kept with the downloaded page (offline, or one not kept yet that can't be fetched: the letter stays).
  readJson(call, pageFile(campaign, id))
    .then((page) => (page ? imageUrl(call, campaign, pagePicture(page.resource)) : null))
    .then((src) => src && initial.replaceWith(h("img", { src, alt: "" })))
    .catch(() => {});
  return h("li", {}, a);
}

let shown = null;
onContext(async (ctx) => {
  const campaign = ctx?.campaign;
  if (!campaign || shown === campaign) return;
  shown = campaign;
  try {
    const [key, data, items] = await Promise.all([call("secrets.get", keyName(campaign)), loadData(call), readJson(call, treeFile(campaign))]);
    if (shown !== campaign) return;
    const names = new Map((items ?? []).map((i) => [i.id, i.name ?? ""]));
    const pinned = (data.pins?.[campaign] ?? []).filter((id) => names.has(id));
    $("world").textContent = (key && data.worlds[campaign]?.name) || "LegendKeeper";
    if (!key || !data.worlds[campaign]) say("Add this campaign's LegendKeeper API key in Settings → Integrations → LegendKeeper to pin pages here.");
    else if (!names.size) say("The world isn't downloaded yet. Open LegendKeeper in the sidebar to download it.");
    else if (!pinned.length) say("No pinned pages. Pin a page with the bookmark next to its title in LegendKeeper.");
    else {
      $("message").hidden = true;
      $("pins").hidden = false;
      $("pins").replaceChildren(...pinned.map((id) => tile(campaign, id, names.get(id))));
    }
  } catch (e) {
    say(`Couldn't read the pinned pages. ${e.message}`, "alert");
  }
  report();
});

// The frame is as tall as what it shows; told after drawing too (a frame next to 0 tall runs no resize observers).
const report = () => call("ui.setHeight", Math.ceil($("home").getBoundingClientRect().height)).catch(() => {});
new ResizeObserver(report).observe($("home"));
useTheme();
