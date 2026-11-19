// The campaigns' linked worlds, saved with storage.*: `worlds[campaignId] = { projectId, name, syncedAt, homeId }`.
// Each campaign's API key is the secret `key-<campaignId>`, never in storage; its downloaded pages are the addon's
// files named `<campaignId>.…`. `call` is koldron.js's, passed in so this runs in tests.

export const keyName = (campaign) => `key-${campaign}`;

export const emptyData = () => ({ worlds: {}, pins: {}, lastPage: {} });

export async function loadData(call) {
  return { ...emptyData(), ...((await call("storage.get")) ?? {}) };
}

let updating = Promise.resolve();
/** Reads the saved data, lets `change` edit it, and saves it; changes from one page run one after another, so one
 *  never writes back a copy older than another's. */
export function updateData(call, change) {
  const run = updating.then(async () => {
    const data = await loadData(call);
    change(data);
    await call("storage.set", data);
  });
  updating = run.catch(() => {});
  return run;
}

/** The world to save for a key that reached `found` (`{ projectId, name }`), after `before` (or none). Another
 *  world than before starts afresh, and its old downloads must go (`clear`). */
export function linkWorld(before, found) {
  const same = before?.projectId === found.projectId;
  return {
    world: { projectId: found.projectId, name: found.name, syncedAt: same ? before.syncedAt : null, homeId: same ? before.homeId : null },
    clear: !!before && !same,
  };
}

/** `data` without anything of the campaign: its world, pins and last page read. */
export function unlink(data, campaign) {
  const drop = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([id]) => id !== campaign));
  return { ...data, worlds: drop(data.worlds), pins: drop(data.pins), lastPage: drop(data.lastPage) };
}

/** Deletes a campaign's downloaded files (pages, tree, pictures). */
export async function clearCache(call, campaign) {
  const files = await call("storage.listFiles");
  for (const f of files.filter((f) => f.name.startsWith(`${campaign}.`))) await call("storage.deleteFile", f.name);
}

/** Saves checked keys (`added`: `[{ campaign, key, world }]`, `world` as found by `worldOf`) and removes keys
 *  (`removed`: campaign ids). Each campaign's key and world are saved together before the next, so a failure part
 *  way never leaves a key with another world's record. */
export async function applyKeys(call, added, removed) {
  let data = await loadData(call); // the latest: another page may have saved since the panel opened
  for (const { campaign, key, world } of added) {
    await call("secrets.set", keyName(campaign), key);
    const linked = linkWorld(data.worlds[campaign], world);
    data = { ...data, worlds: { ...data.worlds, [campaign]: linked.world } };
    await call("storage.set", data);
    // Last: pages a failed delete leaves behind are harmless, as a sync drops pages its world doesn't have.
    if (linked.clear) await clearCache(call, campaign);
  }
  for (const campaign of removed) {
    await call("secrets.delete", keyName(campaign));
    data = unlink(data, campaign);
    await call("storage.set", data);
    await clearCache(call, campaign); // last, as above
  }
}
