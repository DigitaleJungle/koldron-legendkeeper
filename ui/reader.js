// The LegendKeeper reader, a screen in the campaign's sidebar (Koldron's `campaign` page; spec 05 of DM Companion).
// The campaign comes from the context; the place shown is the screen's state (`ui.navigate`): `p=<page>&t=<tab>`, so
// Back and Forward step through pages and tabs. It reads the copy downloaded with Refresh (sync.js), and asks
// LegendKeeper whether an opened page changed.
import { call, onContext, useTheme } from "./koldron.js";
import { keyName, loadData, updateData } from "./worlds.js";
import { calendarsFile, checkPage, indexFile, pageFile, readJson, refreshPages, syncWorld, treeFile } from "./sync.js";
import { ancestors, buildTree, matching, startPage } from "./tree.js";
import { select } from "./collection.js";
import { render } from "./blocks.js";
import { imageUrl } from "./images.js";
import { renderMap } from "./mapview.js";
import { renderTimeline } from "./timelineview.js";
import { renderBoard } from "./boardview.js";
import { publishSearch } from "./search.js";

const $ = (id) => document.getElementById(id);
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const count = new Intl.NumberFormat();
const TELL_EVERY = 4000; // ms between progress notices; Koldron's notification hides after 5 s
/** Where "Open in LegendKeeper" and links into LegendKeeper go; the manifest's `links:` host. */
const APP = "app.legendkeeper.com";

// What's loaded: the campaign and its world (null without a key), its tree and links, and the open page.
let campaign = null;
let linked = null;
let tree = buildTree([]);
let links = null;
let current = null; // the open page, as downloaded
let place = { p: null, t: null };
let syncing = null; // the running sync's cancel flag
let picking = null; // the pages picked to refresh, while picking them
let pins = []; // the campaign's pinned pages (Home's LegendKeeper widget)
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
const searchFailed = (e) => notify(`Couldn't update search. ${e.message}`);
const world = () => linked;

// ---- Showing a message instead of the reader ----------------------------------------------------------------------

function message(text) {
  $("reader").hidden = true;
  $("message").hidden = false;
  $("message-text").textContent = text;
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
  if (link.dataset.page) go({ p: link.dataset.page, t: link.dataset.tab });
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
      return h("li", {}, h("div", { className: "row" }, twisty, pickBox(item), treeLink(item)), hasChildren && open ? treeLevel(item.id) : null);
    }),
  );
}

/** While picking pages to refresh, the box that picks this one. */
function pickBox(item) {
  if (!picking) return null;
  const box = h("input", { type: "checkbox", checked: picking.has(item.id), ariaLabel: `Refresh ${item.name}` });
  box.onchange = () => (box.checked ? picking.add(item.id) : picking.delete(item.id), renderPicking());
  return box;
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
  $("tree-empty").textContent = empty ? "No pages yet. Refresh downloads the world." : "No pages match.";
  if (found) $("tree").replaceChildren(h("ul", { className: "found" }, ...found.map((item) => h("li", { className: "row" }, pickBox(item), treeLink(item, ancestors(tree, item.id).map((a) => a.name).join(" › "))))));
  else $("tree").replaceChildren(empty ? "" : treeLevel(""));
}
$("filter").oninput = renderTree;

// ---- The header ---------------------------------------------------------------------------------------------------

function renderBar() {
  const w = world();
  const online = navigator.onLine;
  const item = place.p ? tree.byId.get(place.p) : null;
  $("title").replaceChildren(item?.name ?? w?.name ?? "LegendKeeper");
  if (current?.resource?.isHidden) $("title").append(h("span", { className: "sr-only", textContent: " (Hidden)" }));
  $("bar").classList.toggle("hatched", !!current?.resource?.isHidden);
  $("crumbs").replaceChildren(...(place.p ? ancestors(tree, place.p) : []).map((a) => h("li", {}, pageLink(a.id, a.name))));
  $("badge").hidden = !current && online;
  $("badge").textContent = online ? "Read only" : "Offline";
  $("refresh-group").hidden = !!syncing || !!picking;
  $("refresh").disabled = $("refresh-more").disabled = !online;
  if (!online) closeMenu();
  $("cancel").hidden = !syncing;
  $("sync-info").textContent = w ? (w.syncedAt ? `Synced ${when.format(w.syncedAt)}` : "Not downloaded yet") : "";
  $("open").hidden = !current;
  const pinned = !!place.p && pins.includes(place.p);
  $("pin").hidden = !item;
  $("pin").setAttribute("aria-pressed", String(pinned));
}

function progressText(p) {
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

// The open map, timeline or board tab, kept while it stays the same (drawing a page again, e.g. for the sidebar, doesn't
// redraw it, so its zoom and place stay).
let widgetKey = null;
let removeWidget = null;
let mapViews = {}; // where each map was left, by "<campaign>/<page>/<tab>"
let timelineView = "list"; // the timeline view last picked
let boardView = "board"; // the board view last picked
let calendars = []; // the world's calendars, for timelines

/** Shows `nodes` as the page body, removing the map, timeline or board that was there. */
function showBody(...nodes) {
  removeWidget?.();
  removeWidget = widgetKey = null;
  $("page").replaceChildren(...nodes);
}

/** Shows a map, timeline or board (`draw(box)` draws it and returns its remover), unless it's already the one shown. */
function showWidget(key, draw) {
  if (widgetKey === key) return;
  const box = document.createElement("div");
  showBody(box);
  widgetKey = key;
  removeWidget = draw(box);
}

function showMap(key, version, map) {
  let saving = null;
  showWidget(`${key}@${version}`, (box) => renderMap(box, {
    call,
    campaign,
    map,
    view: mapViews[key],
    onView: (view) => {
      mapViews[key] = view;
      clearTimeout(saving); // one save after the map stops moving
      saving = setTimeout(() => updateData(call, (data) => (data.mapViews = { ...data.mapViews, [key]: view })).catch(() => {}), 500);
    },
  }));
}

function showBoard(key, board) {
  showWidget(key, (box) =>
    renderBoard(box, {
      call,
      campaign,
      board,
      view: boardView,
      onView: (view) => {
        boardView = view;
        updateData(call, (data) => (data.boardView = view)).catch(() => {}); // not remembered; the view still changes
      },
    }),
  );
}

function showTimeline(key, timeline, calendar) {
  showWidget(key, (box) =>
    renderTimeline(box, {
      timeline,
      calendar,
      view: timelineView,
      onView: (view) => {
        timelineView = view;
        updateData(call, (data) => (data.timelineView = view)).catch(() => {}); // not remembered; the view still changes
      },
    }),
  );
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
  const board = doc?.type === "board" && current.boards?.[doc.id];
  // A map or board gets the whole width; its page's properties show on the page's other tabs.
  $("content").classList.toggle("map-tab", !!(map || board));
  panel.hidden = !!(map || board);
  const timeline = doc?.type === "time" && current.timelines?.[doc.id];
  if (map) showMap(`${campaign}/${place.p}/${doc.id}`, current.updatedAt, map);
  // A timeline names its calendar (Gregorian when it names none).
  else if (board) showBoard(`${campaign}/${place.p}/${doc.id}@${current.updatedAt}`, board);
  else if (timeline) showTimeline(`${campaign}/${place.p}/${doc.id}@${current.updatedAt}`, timeline, calendars.find((c) => c.id === (doc.calendarId ?? "gregorian")) ?? null);
  else if (!doc || doc.type === "blank" || (blocks && blocks.length === 0)) showBody(h("p", { className: "muted", textContent: "This page has no text." }));
  else if (blocks) showBody(...render(blocks, ctx));
  // Anything else (a tab kind LegendKeeper adds later, or one whose data this key can't read).
  else showBody(h("p", { className: "not-shown", textContent: `${doc.name ?? "This tab"} isn't shown here.` }));

  const r = current.resource;
  const properties = (r.properties ?? []).filter((p) => !(p.kind === "unsupported" && BUILT_IN.includes((p.title ?? "").trim().toLowerCase())));
  panel.replaceChildren(
    r.tags?.length ? h("ul", { className: "tags" }, ...r.tags.map((t) => h("li", { textContent: t }))) : "",
    r.aliases?.length ? h("p", { className: "muted", textContent: `Also known as ${r.aliases.join(", ")}` }) : "",
    ...(properties.length ? render(properties, ctx) : [h("p", { className: "muted", textContent: "No properties." })]),
  );
}

// ---- Loading ------------------------------------------------------------------------------------------------------

/** The campaign's world, when it has a key (null otherwise), and where its maps were left. */
async function loadLinked(c) {
  const [key, data] = await Promise.all([call("secrets.get", keyName(c)), loadData(call)]);
  linked = key && data.worlds[c] ? data.worlds[c] : null;
  mapViews = data.mapViews ?? {};
  timelineView = data.timelineView ?? "list";
  boardView = data.boardView ?? "board";
  pins = data.pins?.[c] ?? [];
  return data;
}

async function loadWorld() {
  tree = buildTree((await readJson(call, treeFile(campaign))) ?? []);
  const index = await readJson(call, indexFile(campaign));
  links = index ? Object.fromEntries(Object.entries(index).map(([id, e]) => [id, e.links ?? []])) : null;
  calendars = (await readJson(call, calendarsFile(campaign))) ?? [];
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
    publishSearch(call, readJson).catch(searchFailed); // search keeps the older text until the next try
  }
  renderPage(); // a page that wasn't downloaded and still isn't now says so
}

/** Downloads the changed pages, every page (`{ all: true }`) or the pages picked (`{ pages }`). */
async function refresh(how = {}) {
  if (syncing) return;
  const c = campaign;
  syncing = { cancelled: false };
  renderBar();
  // In Koldron's notification: at the start, then at most every few seconds (before it hides), then when done.
  notify("Downloading…");
  let told = Date.now();
  let downloaded = 0;
  try {
    const onProgress = (p) => {
      if (p.stage === "pages") downloaded = p.done + 1;
      if (Date.now() - told < TELL_EVERY) return;
      told = Date.now();
      notify(progressText(p));
    };
    const options = { cancel: syncing, onProgress };
    if (how.pages) await refreshPages(call, c, how.pages, options);
    else await syncWorld(call, c, { ...options, all: how.all });
    // The open page is downloaded again whatever its dates say.
    if (!how.pages && place.p && c === campaign) await checkPage(call, c, place.p, { force: true }).catch(() => {});
    notify(downloaded ? `Refreshed: ${count.format(downloaded)} ${downloaded === 1 ? "page" : "pages"} downloaded.` : "Refreshed: every page was up to date.");
  } catch (e) {
    notify(syncing.cancelled ? "Refresh cancelled. The pages already downloaded are still here." : `Couldn't refresh. ${e.message} The pages already downloaded are still here.`);
  } finally {
    syncing = null;
  }
  // A cancelled or failed sync keeps the pages it got; show them (and make them findable) either way.
  publishSearch(call, readJson).catch(searchFailed);
  if (c !== campaign) return;
  await loadLinked(c).catch(() => {});
  await loadWorld();
  shownPage = null;
  await arrive(c);
}

$("refresh").onclick = () => refresh();

// ---- The arrow next to Refresh: pick pages to refresh, or refresh all -----------------------------------------------

const menuItems = () => [...$("refresh-menu").querySelectorAll("button:not(:disabled)")];

function openMenu() {
  $("pick-pages").disabled = tree.byId.size === 0;
  const menu = $("refresh-menu");
  menu.hidden = false;
  // Under the arrow, ending at its right edge, but always inside the window (the page column would cut it off).
  const arrow = $("refresh-more").getBoundingClientRect();
  const margin = 8;
  menu.style.top = `${arrow.bottom + 4}px`;
  menu.style.left = `${Math.max(margin, Math.min(arrow.right - menu.offsetWidth, innerWidth - menu.offsetWidth - margin))}px`;
  $("refresh-more").setAttribute("aria-expanded", "true");
  menuItems()[0]?.focus();
}

function closeMenu(focusArrow = false) {
  if ($("refresh-menu").hidden) return;
  $("refresh-menu").hidden = true;
  $("refresh-more").setAttribute("aria-expanded", "false");
  if (focusArrow) $("refresh-more").focus();
}

$("refresh-more").onclick = () => ($("refresh-menu").hidden ? openMenu() : closeMenu());
$("refresh-menu").onkeydown = (e) => {
  const items = menuItems();
  const at = items.indexOf(document.activeElement);
  const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
  if (to !== undefined) {
    e.preventDefault();
    items[to]?.focus();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeMenu(true);
  } else if (e.key === "Tab") closeMenu();
};
document.addEventListener("pointerdown", (e) => !$("refresh-group").contains(e.target) && closeMenu());
addEventListener("resize", () => closeMenu()); // placed for the window it opened in
$("refresh-all").onclick = () => (closeMenu(), refresh({ all: true }));
$("pick-pages").onclick = () => {
  closeMenu();
  picking = new Set();
  renderPicking();
  $("filter").focus();
};

/** Shows or hides picking: the boxes in the tree, how many are picked, and the header's Refresh. */
function renderPicking() {
  const n = picking?.size ?? 0;
  $("picking").hidden = !picking;
  document.body.classList.toggle("picking-pages", !!picking);
  $("picked").textContent = n ? `${count.format(n)} ${n === 1 ? "page" : "pages"} selected` : "Select the pages to download again.";
  $("refresh-picked").disabled = !n || !navigator.onLine;
  if (!$("tree").contains(document.activeElement)) renderTree(); // ticking a box keeps the tree (and its focus) as it is
  renderBar();
}

$("refresh-picked").onclick = () => {
  const pages = [...picking];
  picking = null;
  renderPicking();
  refresh({ pages });
};
$("stop-picking").onclick = () => {
  picking = null;
  renderPicking();
};
$("cancel").onclick = () => syncing && (syncing.cancelled = true);
$("pin").onclick = async () => {
  const [c, p] = [campaign, place.p];
  const pin = !pins.includes(p);
  let saved;
  try {
    await updateData(call, (data) => {
      const list = (data.pins?.[c] ?? []).filter((id) => id !== p);
      data.pins = { ...data.pins, [c]: (saved = pin ? [...list, p] : list) };
    });
  } catch (e) {
    return notify(`Couldn't ${pin ? "pin" : "unpin"} the page. ${e.message}`);
  }
  if (c !== campaign) return;
  pins = saved; // only once it's saved: a failed save leaves the button as it was
  renderBar();
};
$("open").onclick = () => current && world() && openExternal(`https://${APP}/app/${world().projectId}/${current.resource.id}`);
// The header's height, so a map fills the window below it.
new ResizeObserver(() => document.documentElement.style.setProperty("--bar", `${$("bar").offsetHeight}px`)).observe($("bar"));
addEventListener("online", renderPicking);
addEventListener("offline", renderPicking);

/** Shows the place in the state: the campaign's start page, or the page asked for. `c` is the campaign shown. */
let loading = null; // the campaign's world being read; contexts that arrive meanwhile wait for it
async function arrive(c) {
  if (campaign !== c) {
    campaign = c;
    shownPage = null;
    expanded.clear();
    picking = null;
    renderPicking();
    $("filter").value = "";
    loading = loadLinked(c)
      .then(loadWorld)
      .catch((e) => {
        campaign = null; // the next context tries again
        throw e;
      });
  }
  await loading;
  if (campaign !== c) return;
  if (!linked) return message("Add this campaign's LegendKeeper API key in Settings → Integrations → LegendKeeper to read its world here.");
  if (!place.p) {
    const [last, lastTab] = ((await loadData(call)).lastPage?.[campaign] ?? "").split("/");
    const start = startPage(tree, last, linked.homeId);
    if (start) return go({ p: start, t: start === last ? lastTab : null }, true);
  }
  $("message").hidden = true;
  $("reader").hidden = false;
  call("ui.setSidebarButton", true).catch(() => {});
  await showPage();
  // A world never downloaded (just connected in Settings): download it now, once per opening (a failure says so,
  // and Refresh tries again).
  if (!world()?.syncedAt && !syncing && navigator.onLine && !autoSynced.has(campaign)) {
    autoSynced.add(campaign);
    refresh();
  }
}

onContext((ctx) => {
  const params = new URLSearchParams(ctx?.state ?? "");
  place = { p: params.get("p"), t: params.get("t") };
  document.body.classList.toggle("sidebar-hidden", ctx?.sidebarHidden === true);
  arrive(ctx?.campaign ?? null).catch((e) => message(`Couldn't read the LegendKeeper world. ${e.message}`));
});

useTheme();
