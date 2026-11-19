// The addon's saved data (storage.*), shared by its pages. Keys are never here: each campaign's API key is the
// secret `key-<campaignId>`. Downloaded pages are the addon's files, named `<campaignId>.…`.
import { call } from "./koldron.js";
import { emptyData } from "./worlds.js";

export const keyName = (campaign) => `key-${campaign}`;

export async function load() {
  return { ...emptyData(), ...((await call("storage.get")) ?? {}) };
}

export const save = (data) => call("storage.set", data);

/** Deletes a campaign's downloaded files (pages, tree, pictures). */
export async function clearCache(campaign) {
  const files = await call("storage.listFiles");
  for (const f of files.filter((f) => f.name.startsWith(`${campaign}.`))) await call("storage.deleteFile", f.name);
}
