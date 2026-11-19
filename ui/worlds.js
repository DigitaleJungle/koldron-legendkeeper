// The campaigns' linked worlds, as saved: `worlds[campaignId] = { projectId, name, syncedAt, homeId }`.

export const emptyData = () => ({ worlds: {}, pins: {}, lastPage: {} });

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
