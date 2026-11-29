// Pictures from LegendKeeper (page pictures, images in the text), kept as the addon's files so they show offline, and
// shown as blob: URLs (the page's own policy blocks remote images). `call` is koldron.js's.

/** The hosts the manifest lets the addon fetch pictures from (`net:<host>`). */
const HOSTS = ["assets.legendkeeper.com"];
const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

/** FNV-1a, twice with different starts: a short, stable file name for an address (not for security). */
function hash(text) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ text.charCodeAt(i), 0x811c9dc5) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** Where a picture is kept, `{ name, type }`, or null when it isn't one the addon can fetch: https from an allowed
 *  host, and a picture file. */
export function imageFile(campaign, address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const ext = url.pathname.split(".").pop().toLowerCase();
  if (url.protocol !== "https:" || !HOSTS.includes(url.hostname) || !TYPES[ext]) return null;
  return { name: `${campaign}.img.${hash(address)}.${ext}`, type: TYPES[ext] };
}

/** Pictures already kept, or that couldn't be (too big for storage.putFile), this session: not fetched again. */
const kept = new Set();

/** Downloads and keeps the picture at `address` for offline use, without reading or showing it; does nothing when
 *  it's already kept, or when keeping it failed before this session. */
export async function keepImage(call, campaign, address) {
  const file = imageFile(campaign, address);
  if (!file || kept.has(file.name)) return;
  kept.add(file.name);
  let bytes;
  try {
    if ((await call("storage.listFiles")).some((f) => f.name === file.name)) return;
    bytes = await call("net.fetch", address);
  } catch (e) {
    kept.delete(file.name); // offline or a network error: try again next time
    throw e;
  }
  await call("storage.putFile", file.name, bytes); // a refusal (too big) stays marked: not downloaded again this session
}

/** A page's picture: its first sidebar image property with a picture, else its banner; null without one. */
export function pagePicture(resource) {
  const property = (resource?.properties ?? []).find((p) => p.kind === "image" && p.url)?.url;
  const banner = resource?.banner?.enabled === true && resource.banner.url ? resource.banner.url : null;
  return property ?? banner ?? null;
}

/** The image of a downloaded page's first map tab (in the page's tab order) as an address, or null without one: a
 *  map without an image, or an older one only in tiles. */
export function mapPicture(page) {
  const byRank = (a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : 0);
  const doc = [...(page?.resource?.documents ?? [])].sort(byRank).find((d) => d.type === "map");
  return (doc && page.maps?.[doc.id]?.image?.url) || null;
}

/** One blob: URL per picture file for as long as the page is open, so drawing a page again doesn't copy it again. */
const shown = new Map();

/** The picture at `address` (an ArrayBuffer): the kept copy, else downloaded and kept; null when it isn't one the
 *  addon can fetch. */
export async function imageBytes(call, campaign, address) {
  const file = imageFile(campaign, address);
  if (!file) return null;
  let bytes = await call("storage.getFile", file.name);
  if (!bytes) {
    bytes = await call("net.fetch", address);
    // Shown either way; one too big to keep (storage.putFile's 50 MB) just isn't there offline.
    await call("storage.putFile", file.name, bytes.slice(0)).catch(() => {});
  }
  return bytes;
}

/** The picture at `address` as a blob: URL, downloaded the first time; null when it can't be shown. */
// shortcut: a picture replaced in LegendKeeper leaves its old file behind; Remove (or a key for another world) clears them.
export function imageUrl(call, campaign, address) {
  const file = imageFile(campaign, address);
  if (!file) return Promise.resolve(null);
  if (!shown.has(file.name)) {
    const url = imageBytes(call, campaign, address).then((bytes) => URL.createObjectURL(new Blob([bytes], { type: file.type })));
    shown.set(file.name, url);
    url.catch(() => shown.delete(file.name)); // a failed download is tried again next time
  }
  return shown.get(file.name);
}
