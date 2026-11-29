// The LegendKeeper tab of a Koldron NPC's or location's editor (Koldron's `world` page). The context says which entry
// (`{ campaign, kind, id, name }`). Linked: the page's name with Open (in the reader, `ui.openCampaignScreen`) and
// Unlink, then the page as the search preview draws it. Not linked: a search over the world's pages, starting at the
// entry's name; picking one links it. Links are kept in storage (`links`, worlds.js); Koldron stores nothing. Each
// picture of the linked page gets photo-up: an NPC's portrait, or added to a location's images; a location linked to a
// page with a map gets map-up: its map (`world.setPicture`).
import { call, onContext, useTheme } from "./koldron.js";
import { entryKey, keyName, loadData, setLink, updateData } from "./worlds.js";
import { pageFile, readJson, treeFile } from "./sync.js";
import { imageBytes, imageFile, mapPicture } from "./images.js";
import { ancestors, buildTree, matching } from "./tree.js";
import { drawPage, h } from "./pageview.js";

const $ = (id) => document.getElementById(id);
const MAX_RESULTS = 50;

let ctx = null;
let tree = null;
/** Which entry is drawn, so a context for the same one (its name changed) doesn't draw it again. */
let drawn = null;

function show(part, text = "") {
  for (const id of ["message", "linked", "picker"]) $(id).hidden = id !== part;
  if (part === "message") $("message").textContent = text;
}

function fail(text) {
  $("error").hidden = false;
  $("error").textContent = text;
}

onContext((next) => {
  if (!next?.campaign || !next.id) return;
  const key = `${next.campaign}:${next.kind}:${next.id}`;
  const typed = ctx && $("search").value !== ctx.name;
  ctx = next;
  if (drawn === key) {
    if (!typed && !$("picker").hidden) {
      $("search").value = next.name; // keeps up with the name until the DM types their own search
      search();
    }
    return;
  }
  drawn = key;
  draw(key).catch((e) => fail(`Couldn't read the LegendKeeper world. ${e.message}`));
});

async function draw(key) {
  $("error").hidden = true;
  const { campaign, kind, id } = ctx;
  const [secret, data, items] = await Promise.all([call("secrets.get", keyName(campaign)), loadData(call), readJson(call, treeFile(campaign))]);
  if (drawn !== key) return;
  tree = buildTree(items ?? []);
  if (!secret || !data.worlds[campaign]) return show("message", "Add this campaign's LegendKeeper API key in Settings → Integrations → LegendKeeper to link pages.");
  if (!tree.byId.size) return show("message", "The world isn't downloaded yet. Open LegendKeeper in the sidebar to download it.");

  const page = data.links?.[campaign]?.[entryKey(kind, id)];
  if (!page) {
    $("search").value = ctx.name;
    search();
    return show("picker");
  }
  const item = tree.byId.get(page);
  $("title").textContent = item?.name || "Untitled";
  $("open").disabled = !item;
  $("open").onclick = () => call("ui.openCampaignScreen", campaign, `p=${page}`).catch((e) => fail(`Couldn't open the page. ${e.message}`));
  $("unlink").onclick = () => link(null);
  $("unlink").setAttribute("aria-label", `Unlink ${item?.name || "the page"}`);
  $("map").hidden = true;
  show("linked");
  const [nodes, downloaded] = item ? await Promise.all([drawPage(campaign, page), readJson(call, pageFile(campaign, page)).catch(() => null)]) : [null, null];
  if (drawn !== key) return;
  $("page").replaceChildren(
    ...(nodes ?? [h("p", { className: "muted", textContent: item ? "This page isn't downloaded yet." : "This page isn't in the world any more." })]),
  );
  const map = kind === "location" ? mapPicture(downloaded) : null;
  $("map").hidden = !map || !imageFile(campaign, map);
  $("map").onclick = () => usePicture("map", map, $("map"));
  for (const box of $("page").querySelectorAll(".picture[data-url]")) {
    const img = box.querySelector("img");
    const add = () => {
      const label = kind === "npc" ? "Use as the NPC's portrait" : "Add to the location's images";
      const button = h("button", { type: "button", className: "use btn small icon-only", ariaLabel: label }, h("span", { className: "glyph", ariaHidden: "true", textContent: String.fromCodePoint(0xf38b) }));
      button.onclick = () => usePicture(kind === "npc" ? "portrait" : "image", box.dataset.url, button);
      box.append(button);
    };
    // Only on a picture that shows (one that can't be loaded can't be used either).
    if (img?.complete && img.naturalWidth) add();
    else img?.addEventListener("load", add, { once: true });
  }
}

const DONE = { portrait: "Portrait set.", image: "Picture added to the location's images.", map: "Map set." };

/** Stores the picture at `address` for the entry open, in `slot` ("portrait", "image" or "map"). */
async function usePicture(slot, address, button) {
  const { campaign, kind, id } = ctx;
  $("error").hidden = true;
  button.disabled = true;
  try {
    const bytes = await imageBytes(call, campaign, address);
    if (!bytes) throw new Error("It isn't on LegendKeeper's own host.");
    await call("world.setPicture", campaign, kind, id, slot, bytes);
    call("ui.notify", DONE[slot]).catch(() => {});
  } catch (e) {
    fail(`Couldn't use the picture. ${e.message}`);
  } finally {
    button.disabled = false;
  }
}

/** Links the entry to `page`, or unlinks it (null), then draws it again. */
async function link(page) {
  const { campaign, kind, id } = ctx;
  try {
    await updateData(call, (data) => setLink(data, campaign, kind, id, page));
  } catch (e) {
    return fail(`Couldn't save the link. ${e.message}`);
  }
  const key = drawn;
  await draw(key).catch((e) => fail(`Couldn't read the LegendKeeper world. ${e.message}`));
  (page ? $("open") : $("search")).focus();
}

function search() {
  const query = $("search").value.trim();
  const found = query ? matching(tree, query).slice(0, MAX_RESULTS) : [];
  $("results").replaceChildren(
    ...(query && !found.length ? [h("li", { className: "muted", textContent: "No pages match." })] : []),
    ...found.map((item) => {
      const path = ancestors(tree, item.id).map((a) => a.name).join(" / ");
      const button = h("button", { type: "button" }, item.name || "Untitled", path ? h("span", { className: "path", textContent: path }) : null);
      button.onclick = () => link(item.id);
      return h("li", {}, button);
    }),
  );
}

$("search").oninput = search;
useTheme();
