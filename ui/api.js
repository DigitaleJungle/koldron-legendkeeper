// LegendKeeper's v3 REST API, read only (GET). `net` is how a request goes out: `(url, options) => ArrayBuffer`,
// in the addon `(url, options) => call("net.fetch", url, options)`. Kept free of koldron.js so it runs in tests.

export const API = "https://www.legendkeeper.com/api/v3/";
const PAGE_SIZE = "100";
/** net.fetch refuses an error status, so a 429's Retry-After can't be read: wait this long (s) before each retry. */
const BUSY_WAITS = [10, 30, 60];

const sleep = (s) => new Promise((done) => setTimeout(done, s * 1000));

/** The HTTP status in a net.fetch error ("… http status: 401"), or null for any other failure. */
export function statusOf(error) {
  const found = /status:?\s*(\d{3})/i.exec(String(error?.message ?? error));
  return found ? Number(found[1]) : null;
}

/** What to tell the DM about a failed request, as DM Companion's `status_error`. */
export function errorText(error) {
  const status = statusOf(error);
  if (status === 401) return "LegendKeeper didn't accept the API key. It may have been revoked; use a new one.";
  if (status === 402) return "API keys need the world's owner to be on a paid LegendKeeper plan (a trial doesn't count).";
  if (status === 403) return "This API key isn't allowed to read that. Check its role in LegendKeeper.";
  if (status === 404) return "LegendKeeper doesn't have that any more.";
  if (status !== null) return `LegendKeeper answered with error ${status}.`;
  return `Couldn't reach LegendKeeper: ${String(error?.message ?? error)}`;
}

/** One GET, as parsed JSON. A 429 waits and tries again; other errors throw with `errorText`. */
export async function get(net, key, path, query = {}, wait = sleep) {
  const search = new URLSearchParams(query).toString();
  const url = `${API}${path}${search ? `?${search}` : ""}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const bytes = await net(url, { headers: { Authorization: `Bearer ${key}` } });
      try {
        return JSON.parse(new TextDecoder().decode(bytes));
      } catch (e) {
        throw new Error(`LegendKeeper sent something unexpected: ${e.message}`);
      }
    } catch (e) {
      if (e.message?.startsWith("LegendKeeper sent")) throw e;
      if (statusOf(e) === 429 && attempt < BUSY_WAITS.length) {
        await wait(BUSY_WAITS[attempt]);
        continue;
      }
      if (statusOf(e) === 429) throw new Error("LegendKeeper is busy. Try again in a few minutes.");
      throw new Error(errorText(e));
    }
  }
}

/** Every item of a paged list (`{ data, hasMore, nextCursor }`). */
export async function all(net, key, path, onProgress = () => {}, wait = sleep) {
  const items = [];
  let cursor = null;
  for (;;) {
    const page = await get(net, key, path, cursor ? { limit: PAGE_SIZE, cursor } : { limit: PAGE_SIZE }, wait);
    items.push(...(Array.isArray(page?.data) ? page.data : []));
    onProgress(items.length);
    cursor = typeof page?.nextCursor === "string" ? page.nextCursor : null;
    if (page?.hasMore !== true || !cursor) return items;
  }
}

/** The world a key belongs to (a key only ever sees its own project): `{ projectId, name }`. */
export async function worldOf(net, key) {
  const projects = await get(net, key, "projects");
  const project = Array.isArray(projects?.data) ? projects.data[0] : null;
  if (!project) throw new Error("This key has no LegendKeeper world.");
  if (typeof project.id !== "string" || !project.id) throw new Error("LegendKeeper sent a world without an id.");
  return { projectId: project.id, name: typeof project.name === "string" && project.name ? project.name : "LegendKeeper" };
}
