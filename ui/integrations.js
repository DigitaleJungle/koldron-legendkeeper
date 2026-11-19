// Settings → Integrations → LegendKeeper: an API key per campaign, kept in the system keychain (`key-<campaignId>`),
// and the world it belongs to. Every change waits for the Settings dialog's Save, where new keys are checked with
// LegendKeeper first: a refused key saves nothing.
import { call, onSettings, setUnsaved, useTheme } from "./koldron.js";
import { worldOf } from "./api.js";
import { clearCache, keyName, load, save } from "./store.js";
import { linkWorld, unlink } from "./worlds.js";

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
  const button = (text, label) => h("button", { type: "button", className: "btn small", textContent: text, ariaLabel: `${label} for ${campaign.name}` });
  const el = {
    world: h("span", { className: "world" }),
    saved: h("span", { className: "row" }, h("span", { className: "status", textContent: "Saved in the system keychain" })),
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
  el.saved.hidden = !keySaved || replacing || removing;
  el.removed.hidden = !removing;
  el.entry.hidden = (keySaved && !replacing) || removing;
  el.cancel.hidden = !replacing;
}

function changed(row) {
  setUnsaved(hasChanges());
  render(row);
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
    data = await load(); // the latest: another page may have saved since this one opened
    for (const [row, world] of found) {
      await call("secrets.set", keyName(row.campaign.id), typed(row));
      const linked = linkWorld(data.worlds[row.campaign.id], world);
      if (linked.clear) await clearCache(row.campaign.id);
      data.worlds[row.campaign.id] = linked.world;
      row.keySaved = true;
    }
    for (const row of rows.filter((r) => r.removing)) {
      await call("secrets.delete", keyName(row.campaign.id));
      await clearCache(row.campaign.id);
      data = unlink(data, row.campaign.id);
      row.keySaved = false;
    }
    await save(data);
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
    data = await load();
    rows = campaigns.map(buildRow);
    await Promise.all(rows.map(async (r) => (r.keySaved = !!(await call("secrets.get", keyName(r.campaign.id))))));
    rows.forEach(render);
    $("campaigns").replaceChildren(...rows.map((r) => r.el.root));
    $("campaigns").hidden = rows.length === 0;
    $("empty").hidden = rows.length > 0;
  } catch (e) {
    showError(e);
  } finally {
    $("loading").hidden = true;
  }
})();
