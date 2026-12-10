// Settings → Integrations → LegendKeeper: an API key per campaign, kept in the system keychain (`key-<campaignId>`),
// and the world it belongs to. Every change waits for the Settings dialog's Save, where new keys are checked with
// LegendKeeper first: a refused key saves nothing.
import { call, onSettings, setUnsaved, useTheme } from "./koldron.js";
import { worldOf } from "./api.js";
import { applyKeys, keyName, loadData, updateData } from "./worlds.js";
import { publishSearch } from "./search.js";
import { readJson } from "./sync.js";

const $ = (id) => document.getElementById(id);
const net = (url, options) => call("net.fetch", url, options);

/** One row per active campaign: `{ campaign, keySaved, replacing, removing, el }` (`el`: its parts). */
let rows = [];
let data = null;

const typed = (row) => row.el.input.value.trim();
const hasChanges = () => rows.some((r) => typed(r) || r.removing);

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function buildRow(campaign) {
  const button = (text, label) => h("button", { type: "button", className: "btn btn-small", textContent: text, ariaLabel: `${label} for ${campaign.name}` });
  const el = {
    world: h("span", { className: "world" }),
    saved: h("span", { className: "row" }),
    replace: button("Replace", "Replace key"),
    remove: button("Remove", "Remove key"),
    removed: h("span", { className: "row" }, h("span", { className: "status", textContent: "Removed when you save" })),
    undo: button("Undo", "Keep key"),
    entry: h("span", { className: "row" }),
    input: h("input", { type: "password", autocomplete: "off", spellcheck: false, placeholder: "API key", ariaLabel: `API key for ${campaign.name}` }),
    cancel: button("Cancel", "Keep the saved key"),
  };
  el.saved.append(el.replace, el.remove);
  el.removed.append(el.undo);
  el.entry.append(el.input, el.cancel);
  el.root = h("li", { className: "campaign" }, h("span", { className: "name", textContent: campaign.name }), el.world, h("div", { className: "key" }, el.saved, el.removed, el.entry));
  const row = { campaign, keySaved: false, replacing: false, removing: false, el };

  el.input.oninput = () => setUnsaved(hasChanges());
  el.replace.onclick = () => {
    row.replacing = true;
    render(row);
    el.input.focus();
  };
  el.cancel.onclick = () => {
    row.replacing = false;
    el.input.value = "";
    changed(row);
    el.replace.focus();
  };
  el.remove.onclick = () => {
    row.removing = true;
    changed(row);
    el.undo.focus();
  };
  el.undo.onclick = () => {
    row.removing = false;
    changed(row);
    el.remove.focus();
  };
  return row;
}

function render(row) {
  const { el, keySaved, replacing, removing } = row;
  const world = data.worlds[row.campaign.id];
  el.world.textContent = world ? (keySaved ? world.name : `${world.name} · key missing`) : "—";
  // A world whose key went missing can still be removed (or given a new key with Replace).
  const linked = keySaved || !!world;
  el.saved.hidden = !linked || replacing || removing;
  el.removed.hidden = !removing;
  el.entry.hidden = (linked && !replacing) || removing;
  el.cancel.hidden = !replacing;
}

function changed(row) {
  setUnsaved(hasChanges());
  render(row);
}

/** The reader's sidebar item shows only in campaigns with a key (it starts hidden: the manifest's `visible: false`).
 *  A failure shows under the list; the keys stay manageable either way. */
// Koldron keeps the choice: only campaigns whose reader changed are sent again (each one is a write to disk).
async function showReaders() {
  try {
    const shown = (await loadData(call)).readerShown ?? {};
    const changed = rows.filter((r) => shown[r.campaign.id] !== r.keySaved);
    for (const row of changed) await call("campaign.setVisible", row.campaign.id, row.keySaved);
    if (changed.length) await updateData(call, (d) => (d.readerShown = { ...d.readerShown, ...Object.fromEntries(changed.map((r) => [r.campaign.id, r.keySaved])) }));
  } catch (e) {
    showError(new Error(`Couldn't show or hide LegendKeeper in the campaigns' sidebars. ${e.message}`));
  }
}

function showError(e) {
  $("error").textContent = e ? String(e.message ?? e) : "";
  $("error").hidden = !e;
}

onSettings(async (action) => {
  showError(null);
  if (action === "save") {
    // Every new key is checked before anything is saved, so one refused key leaves all as it was.
    const found = new Map();
    for (const row of rows.filter(typed)) {
      try {
        found.set(row, await worldOf(net, typed(row)));
      } catch (e) {
        throw new Error(`${row.campaign.name}: ${e.message}`);
      }
    }
    const added = [...found].map(([row, world]) => ({ campaign: row.campaign.id, key: typed(row), world }));
    const removed = rows.filter((r) => r.removing).map((r) => r.campaign.id);
    try {
      await applyKeys(call, added, removed);
    } finally {
      // Show what was saved, also after a failure part way (the dialog then stays open with the error).
      data = await loadData(call);
      for (const row of rows) row.keySaved = !!(await call("secrets.get", keyName(row.campaign.id)).catch(() => row.keySaved));
      rows.forEach(render);
      await showReaders();
      // A removed key's pages leave search; a new key's world becomes findable once the reader downloads it.
      await publishSearch(call, readJson).catch((e) => showError(new Error(`Couldn't update search. ${e.message}`)));
    }
  }
  for (const row of rows) {
    row.replacing = row.removing = false;
    row.el.input.value = "";
    render(row);
  }
  setUnsaved(false);
});

// The panel's frame is as tall as its content.
new ResizeObserver(() => call("ui.setHeight", Math.ceil($("panel").getBoundingClientRect().height) + 4).catch(() => {})).observe($("panel"));

useTheme();
(async () => {
  try {
    const campaigns = await call("campaigns.list");
    data = await loadData(call);
    rows = campaigns.map(buildRow);
    await Promise.all(rows.map(async (r) => (r.keySaved = !!(await call("secrets.get", keyName(r.campaign.id))))));
    rows.forEach(render);
    $("campaigns").replaceChildren(...rows.map((r) => r.el.root));
    $("campaigns").hidden = rows.length === 0;
    $("empty").hidden = rows.length > 0;
    $("loading").hidden = true;
    await showReaders(); // also for keys saved before the item could be hidden
  } catch (e) {
    $("loading").hidden = true;
    showError(e);
  }
})();
