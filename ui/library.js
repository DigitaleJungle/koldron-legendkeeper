// The LegendKeeper reader, Koldron's Library tab (spec 05 of DM Companion). The place shown is the tab's state
// (`ui.navigate`): `c=<campaign>&p=<page>&t=<tab>`, so Back and Forward step through pages and tabs. It reads the
// copy downloaded with Refresh all (sync.js), and asks LegendKeeper whether an opened page changed.
import { call, onContext, useTheme } from "./koldron.js";
import { keyName, loadData, updateData } from "./worlds.js";
import { checkPage, indexFile, pageFile, readJson, syncWorld, treeFile } from "./sync.js";
import { ancestors, buildTree, matching, startPage } from "./tree.js";
import { select } from "./collection.js";
import { render } from "./blocks.js";
import { imageUrl } from "./images.js";
import { renderMap } from "./mapview.js";

const $ = (id) => document.getElementById(id);
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const count = new Intl.NumberFormat();
/** Where "Open in LegendKeeper" and links into LegendKeeper go; the manifest's `links:` host. */
const APP = "app.legendkeeper.com";

// What's loaded: the campaigns with a key, the open campaign's world, tree and links, and the open page.
let campaigns = []; // [{ id, name, world }]
let campaign = null;
let tree = buildTree([]);
let links = null;
let current = null; // the open page, as downloaded
let place = { c: null, p: null, t: null };
let syncing = null; // the running sync's cancel flag
const expanded = new Set();
const autoSynced = new Set(); // campaigns downloaded on their own since the tab opened

function h(tag, { dataset, ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const stateOf = (p) => new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();
const go = (p, replace = false) => call("ui.navigate", stateOf(p), replace).catch(() => {});
const notify = (message) => call("ui.notify", message).catch(() => {});
const world = () => campaigns.find((c) => c.id === campaign)?.world;

// ---- Showing a message instead of the reader ----------------------------------------------------------------------

function message(text, picker = null) {
  $("reader").hidden = true;
  $("message").hidden = false;
  $("message-text").textContent = text;
  $("picker").hidden = !picker;
  if (picker) $("picker").replaceChildren(...picker);
  call("ui.setSidebarButton", false).catch(() => {});
}

// ---- Links inside pages -------------------------------------------------------------------------------------------

function pageLink(id, label) {
  return h("a", { href: "#", className: "mention", textContent: label, dataset: { page: id } });
}

/** A web link: into LegendKeeper it opens in the browser; others show their address, as the addon can't open them. */
function webLink(text, url) {
  let host = null;
  try {
    host = new URL(url).hostname;
  } catch {
    // not an address: shown as text
  }
  if (host === APP) return h("a", { href: "#", className: "web", textContent: text, dataset: { web: url } });
  return text === url ? h("span", { className: "address", textContent: url }) : h("span", {}, text, h("span", { className: "address", textContent: ` (${url})` }));
}

async function openExternal(url) {
  try {
    await call("ui.openExternal", url);
  } catch (e) {
    notify(`Couldn't open it. ${e.message}`);
  }
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-page], a[data-web]");
  if (!link) return;
  event.preventDefault();
  if (link.dataset.page) go({ c: campaign, p: link.dataset.page, t: link.dataset.tab });
  else openExternal(link.dataset.web);
});

// ---- The page tree ------------------------------------------------------------------------------------------------

function treeLevel(parent) {
  return h(
    "ul",
    { className: parent ? "nested" : "" },
    ...(tree.children.get(parent) ?? []).map((item) => {
      const hasChildren = tree.children.has(item.id);
      const open = expanded.has(item.id);
      const twisty = hasChildren
        ? h("button", { type: "button", className: `twisty${open ? " open" : ""}`, ariaExpanded: String(open), ariaLabel: `${open ? "Collapse" : "Expand"} ${item.name}`, textContent: "›" })
        : h("span", { className: "twisty", ariaHidden: "true" });
      if (hasChildren) twisty.onclick = () => (expanded.has(item.id) ? expanded.delete(item.id) : expanded.add(item.id), renderTree());
      return h("li", {}, h("div", { className: "row" }, twisty, treeLink(item)), hasChildren && open ? treeLevel(item.id) : null);
    }),
  );
}

function treeLink(item, path = null) {
  const a = h("a", { href: "#", className: item.isHidden ? "hatched" : "", dataset: { page: item.id } }, item.name);
  if (item.isHidden) a.append(h("span", { className: "sr-only", textContent: " (Hidden)" }));
  if (path) a.append(h("span", { className: "muted path", textContent: path }));
  if (item.id === place.p) a.setAttribute("aria-current", "page");
  return a;
}

function renderTree() {
  const filter = $("filter").value.trim();
  const empty = tree.byId.size === 0;
  const found = filter && !empty ? matching(tree, filter) : null;
  $("tree-empty").hidden = !empty && !(found && found.length === 0);
  $("tree-empty").textContent = empty ? "No pages yet. Refresh all downloads the world." : "No pages match.";
  if (found) $("tree").replaceChildren(h("ul", { className: "found" }, ...found.map((item) => h("li", {}, treeLink(item, ancestors(tree, item.id).map((a) => a.name).join(" › "))))));
  else $("tree").replaceChildren(empty ? "" : treeLevel(""));
}
$("filter").oninput = renderTree;

// ---- The header ---------------------------------------------------------------------------------------------------

function renderBar() {
  const w = world();
  const online = navigator.onLine;
  $("campaign").hidden = campaigns.length < 2;
  $("campaign").replaceChildren(...campaigns.map((c) => h("option", { value: c.id, textContent: c.name, selected: c.id === campaign })));
  const item = place.p ? tree.byId.get(place.p) : null;
  $("title").replaceChildren(item?.name ?? w?.name ?? "LegendKeeper");
  if (current?.resource?.isHidden) $("title").append(h("span", { className: "sr-only", textContent: " (Hidden)" }));
  $("bar").classList.toggle("hatched", !!current?.resource?.isHidden);
  $("crumbs").replaceChildren(...(place.p ? ancestors(tree, place.p) : []).map((a) => h("li", {}, pageLink(a.id, a.name))));
  $("badge").hidden = !current && online;
  $("badge").textContent = online ? "Read only" : "Offline";
  $("refresh").hidden = !!syncing;
  $("refresh").disabled = !online;
  $("cancel").hidden = !syncing;
  $("progress").hidden = !syncing;
  $("sync-info").hidden = !!syncing;
  $("sync-info").textContent = w ? (w.syncedAt ? `Synced ${when.format(w.syncedAt)}` : "Not downloaded yet") : "";
  $("open").hidden = !current;
}

function progressText(p) {
  if (!p) return "Downloading…";
  return p.stage === "tree" ? `Listing pages… ${count.format(p.done)}` : `Downloading pages… ${count.format(p.done + 1)} of ${count.format(p.total)}`;
}

// ---- The page -----------------------------------------------------------------------------------------------------

const byRank = (a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : 0);
// LegendKeeper's built-in Tags and Aliases properties come as placeholders the API can't fill; the page's tags and
// aliases show above the properties instead.
const BUILT_IN = ["tags", "aliases"];

function context() {
  return {
    names: new Map([...tree.byId.values()].map((i) => [i.id, i.name])),
    pageLink,
    webLink,
    collection: (filter) => select(tree, filter, place.p ?? "", links),
    image: (url) => imageUrl(call, campaign, url),
  };
}

// The open map tab, kept while it stays the same map (drawing a page again, e.g. for the sidebar, doesn't redraw it).
let mapKey = null;
let removeMap = null;
let mapViews = {}; // where each map was left, by "<campaign>/<page>/<tab>"

/** Shows `nodes` as the page body, removing the map that was there. */
function showBody(...nodes) {
  removeMap?.();
  removeMap = mapKey = null;
  $("page").replaceChildren(...nodes);
}

function showMap(key, version, map) {
  if (mapKey === `${key}@${version}`) return;
  const box = document.createElement("div");
  showBody(box);
  mapKey = `${key}@${version}`;
  let saving = null;
  removeMap = renderMap(box, {
    call,
    campaign,
    map,
    view: mapViews[key],
    onView: (view) => {
      mapViews[key] = view;
      clearTimeout(saving); // one save after the map stops moving
      saving = setTimeout(() => updateData(call, (data) => (data.mapViews = { ...data.mapViews, [key]: view })).catch(() => {}), 500);
    },
  });
}

function renderPage() {
  renderBar();
  const page = $("page");
  const tabs = $("tabs");
  const panel = $("panel");
  tabs.hidden = true;
  panel.hidden = !current;
  $("content").classList.remove("map-tab");
  if (!place.p) return showBody(h("p", { className: "muted", textContent: tree.byId.size ? "Pick a page on the left." : "" }));
  if (!current) return showBody(h("p", { className: "muted", role: "status", textContent: checking ? "Loading…" : "This page isn't downloaded yet." }));

  const ctx = context();
  const documents = [...(current.resource.documents ?? [])].sort(byRank);
  const doc = documents.find((d) => d.id === place.t) ?? documents[0];
  if (documents.length > 1) {
    const hadFocus = tabs.contains(document.activeElement); // drawn again below: keep the focus on the tabs
    tabs.hidden = false;
    tabs.replaceChildren(
      ...documents.map((d) => {
        const tab = h("button", { type: "button", id: `tab-${d.id}`, className: `tab${d.isHidden ? " hatched" : ""}`, role: "tab", textContent: d.name ?? "" });
        if (d.isHidden) tab.append(h("span", { className: "sr-only", textContent: " (Hidden)" }));
        tab.setAttribute("aria-selected", String(d === doc));
        tab.setAttribute("aria-controls", "page");
        tab.tabIndex = d === doc ? 0 : -1;
        tab.onclick = () => go({ ...place, t: d.id });
        tab.onkeydown = (e) => {
          const at = documents.indexOf(doc);
          const n = documents.length;
          const to = { ArrowRight: (at + 1) % n, ArrowLeft: (at - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          go({ ...place, t: documents[to].id });
        };
        return tab;
      }),
    );
    if (hadFocus) $(`tab-${doc.id}`)?.focus();
  }
  page.classList.toggle("hatched", !!doc?.isHidden);
  if (documents.length > 1) page.setAttribute("role", "tabpanel");
  else page.removeAttribute("role");
  const blocks = doc && current.blocks?.[doc.id]?.blocks;
  const map = doc?.type === "map" && current.maps?.[doc.id];
  // A map gets the whole width; its page's properties show on the page's other tabs.
  $("content").classList.toggle("map-tab", !!map);
  panel.hidden = !!map;
  if (map) showMap(`${campaign}/${place.p}/${doc.id}`, current.updatedAt, map);
  else if (!doc || doc.type === "blank" || (blocks && blocks.length === 0)) showBody(h("p", { className: "muted", textContent: "This page has no text." }));
  else if (blocks) showBody(...render(blocks, ctx));
  // Timelines and boards come in the next steps of Phase 3.
  else showBody(h("p", { className: "not-shown", textContent: `${doc.name ?? "This tab"} (${doc.type}) isn't shown here yet.` }));

  const r = current.resource;
  const properties = (r.properties ?? []).filter((p) => !(p.kind === "unsupported" && BUILT_IN.includes((p.title ?? "").trim().toLowerCase())));
  panel.replaceChildren(
    r.tags?.length ? h("ul", { className: "tags" }, ...r.tags.map((t) => h("li", { textContent: t }))) : "",
    r.aliases?.length ? h("p", { className: "muted", textContent: `Also known as ${r.aliases.join(", ")}` }) : "",
    ...(properties.length ? render(properties, ctx) : [h("p", { className: "muted", textContent: "No properties." })]),
  );
}

// ---- Loading ------------------------------------------------------------------------------------------------------

async function loadCampaigns() {
  const [list, data] = await Promise.all([call("campaigns.list"), loadData(call)]);
  const keyed = await Promise.all(list.map(async (c) => ((await call("secrets.get", keyName(c.id))) && data.worlds[c.id] ? { ...c, world: data.worlds[c.id] } : null)));
  campaigns = keyed.filter(Boolean);
  mapViews = data.mapViews ?? {};
  return data;
}

async function loadWorld() {
  tree = buildTree((await readJson(call, treeFile(campaign))) ?? []);
  const index = await readJson(call, indexFile(campaign));
  links = index ? Object.fromEntries(Object.entries(index).map(([id, e]) => [id, e.links ?? []])) : null;
}

let shownPage = null; // the page asked for last, so a slow load can't show an older page
let remembered = null;
let checking = false; // asking LegendKeeper about the open page
async function showPage() {
  const [c, p, t] = [campaign, place.p, place.t];
  const key = `${c}/${p}`;
  for (const a of p ? ancestors(tree, p) : []) expanded.add(a.id);
  renderTree();
  const opened = shownPage !== key;
  if (opened) {
    shownPage = key;
    current = null;
    checking = !!p && navigator.onLine && !syncing; // a missing page says "Loading…" until LegendKeeper was asked
    const page = p ? await readJson(call, pageFile(c, p)) : null;
    if (shownPage !== key) return;
    current = page;
  }
  renderPage();
  if (!p) return;
  if (remembered !== `${key}/${t}`) {
    remembered = `${key}/${t}`;
    updateData(call, (data) => (data.lastPage = { ...data.lastPage, [c]: t ? `${p}/${t}` : p })).catch(() => {}); // not remembered; the reader still works
  }
  // A page just opened: ask LegendKeeper whether it changed (one request). Offline, or on any failure, the
  // downloaded copy stays.
  if (!opened || !checking) return;
  const newer = await checkPage(call, c, p).catch(() => null);
  if (shownPage !== key) return;
  checking = false;
  if (newer) {
    current = newer;
    await loadWorld();
  }
  renderPage(); // a page that wasn't downloaded and still isn't now says so
}

async function refresh() {
  if (syncing) return;
  const c = campaign;
  syncing = { cancelled: false };
  renderBar();
  $("progress").textContent = progressText(null);
  try {
    await syncWorld(call, c, { cancel: syncing, onProgress: (p) => ($("progress").textContent = progressText(p)) });
    // The open page is downloaded again whatever its dates say.
    if (place.p && c === campaign) await checkPage(call, c, place.p, { force: true }).catch(() => {});
  } catch (e) {
    if (!syncing.cancelled) notify(`Couldn't refresh. ${e.message} The pages already downloaded are still here.`);
  } finally {
    syncing = null;
  }
  // A cancelled or failed sync keeps the pages it got; show them either way.
  await loadCampaigns().catch(() => {});
  if (c !== campaign) return;
  await loadWorld();
  shownPage = null;
  await arrive();
}

$("refresh").onclick = refresh;
$("cancel").onclick = () => syncing && (syncing.cancelled = true);
$("open").onclick = () => current && world() && openExternal(`https://${APP}/app/${world().projectId}/${current.resource.id}`);
$("campaign").onchange = () => go({ c: $("campaign").value });
// The header's height, so a map fills the window below it.
new ResizeObserver(() => document.documentElement.style.setProperty("--bar", `${$("bar").offsetHeight}px`)).observe($("bar"));
addEventListener("online", renderBar);
addEventListener("offline", renderBar);

/** Shows the place in the state: a campaign to pick, the campaign's start page, or the page asked for. */
async function arrive() {
  if (campaigns.length === 0) return message("Add a campaign's LegendKeeper API key in Settings → Integrations → LegendKeeper to read its world here.");
  const data = await loadData(call);
  if (!place.c || !campaigns.some((c) => c.id === place.c)) {
    if (campaigns.length === 1) return go({ c: campaigns[0].id }, true);
    return message(
      "Pick a campaign.",
      campaigns.map((c) => h("li", {}, h("button", { type: "button", className: "btn", textContent: `${c.name} · ${c.world.name}`, onclick: () => go({ c: c.id }) }))),
    );
  }
  if (campaign !== place.c) {
    campaign = place.c;
    expanded.clear();
    $("filter").value = "";
    await loadWorld();
  }
  if (!place.p) {
    const [last, lastTab] = (data.lastPage?.[campaign] ?? "").split("/");
    const start = startPage(tree, last, world()?.homeId);
    if (start) return go({ c: campaign, p: start, t: start === last ? lastTab : null }, true);
  }
  $("message").hidden = true;
  $("reader").hidden = false;
  call("ui.setSidebarButton", true).catch(() => {});
  await showPage();
  // A world never downloaded (just connected in Settings): download it now, once per opening (a failure says so,
  // and Refresh all tries again).
  if (!world()?.syncedAt && !syncing && navigator.onLine && !autoSynced.has(campaign)) {
    autoSynced.add(campaign);
    refresh();
  }
}

onContext((ctx) => {
  const params = new URLSearchParams(ctx?.state ?? "");
  place = { c: params.get("c"), p: params.get("p"), t: params.get("t") };
  document.body.classList.toggle("sidebar-hidden", ctx?.sidebarHidden === true);
  ready.then(arrive).catch((e) => message(`Couldn't read the LegendKeeper world. ${e.message}`));
});

useTheme();
const ready = loadCampaigns();
