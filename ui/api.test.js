import { describe, expect, it } from "vitest";
import { all, errorText, get, statusOf, worldOf } from "./api.js";

const json = (value) => new TextEncoder().encode(JSON.stringify(value)).buffer;
const failing = (status) => new Error(`https://www.legendkeeper.com/api/v3/projects: http status: ${status}`);
const noWait = async () => {};

describe("LegendKeeper API", () => {
  it("reads the status from net.fetch's error and explains it", () => {
    expect(statusOf(failing(401))).toBe(401);
    expect(statusOf(new Error("timed out"))).toBe(null);
    expect(errorText(failing(402))).toMatch(/paid LegendKeeper plan/);
    expect(errorText(failing(500))).toBe("LegendKeeper answered with error 500.");
    expect(errorText(new Error("dns"))).toBe("Couldn't reach LegendKeeper: dns");
  });

  it("sends the key, retries when busy and gives up after three waits", async () => {
    const seen = [];
    let busy = 2;
    const net = async (url, options) => {
      seen.push([url, options.headers.Authorization]);
      if (busy-- > 0) throw failing(429);
      return json({ ok: 1 });
    };
    expect(await get(net, "k", "projects", { limit: "1" }, noWait)).toEqual({ ok: 1 });
    expect(seen[0]).toEqual(["https://www.legendkeeper.com/api/v3/projects?limit=1", "Bearer k"]);
    expect(seen.length).toBe(3);
    await expect(get(async () => { throw failing(429); }, "k", "x", {}, noWait)).rejects.toThrow(/busy/);
    await expect(get(async () => { throw failing(401); }, "k", "x", {}, noWait)).rejects.toThrow(/didn't accept/);
  });

  it("follows the cursor through every page", async () => {
    const pages = { "": { data: [1, 2], hasMore: true, nextCursor: "c2" }, c2: { data: [3], hasMore: false } };
    const net = async (url) => json(pages[new URL(url).searchParams.get("cursor") ?? ""]);
    const counts = [];
    expect(await all(net, "k", "projects/p/resources", (n) => counts.push(n), noWait)).toEqual([1, 2, 3]);
    expect(counts).toEqual([2, 3]);
  });

  it("finds the key's world", async () => {
    expect(await worldOf(async () => json({ data: [{ id: "p1", name: "Eberron" }] }), "k")).toEqual({ projectId: "p1", name: "Eberron" });
    await expect(worldOf(async () => json({ data: [] }), "k")).rejects.toThrow(/no LegendKeeper world/);
  });
});
