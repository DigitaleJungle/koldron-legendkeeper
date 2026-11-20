import { describe, expect, it } from "vitest";
import { checkPage, linksOf, needsDownload, refreshPages, stamps, syncWorld, withoutTemplates } from "./sync.js";

const json = (value) => new TextEncoder().encode(JSON.stringify(value)).buffer;
const read = (buffer) => JSON.parse(new TextDecoder().decode(buffer));

/** A fake Koldron (storage, files, the key) in front of a fake LegendKeeper project `p`, whose pages are `lk.pages`
 *  (id → resource) and whose tab data is `lk.docs` (path after `projects/p/` → answer; missing means 404). Pages in
 *  `lk.gone` are listed but answer 404, as if deleted after the list was read. */
function fake(lk) {
  const state = { stored: { worlds: { c: { projectId: "p", name: "Old", syncedAt: null, homeId: null } } }, files: new Map(), requests: [] };
  const answer = (path) => {
    if (path === "projects/p") return { name: "Eberron", homeResourceId: "home" };
    if (path === "projects/p/calendars") return { data: [{ id: "cal" }] };
    if (path.startsWith("projects/p/resources?")) return { data: Object.values(lk.pages), hasMore: false };
    const id = /^projects\/p\/resources\/([^/?]+)$/.exec(path)?.[1];
    if (id && lk.pages[id] && !lk.gone?.includes(id)) return lk.pages[id];
    const doc = lk.docs[path.replace("projects/p/", "").split("?")[0]];
    if (doc) return doc;
    throw new Error(`https://www.legendkeeper.com/api/v3/${path}: http status: 404`);
  };
  const call = async (name, ...args) => {
    switch (name) {
      case "secrets.get": return args[0] === "key-c" ? "k" : null;
      case "storage.get": return state.stored;
      case "storage.set": return void (state.stored = args[0]);
      case "storage.getFile": return state.files.get(args[0]) ?? null;
      case "storage.putFile": return void state.files.set(args[0], args[1]);
      case "storage.deleteFile": return void state.files.delete(args[0]);
      case "storage.listFiles": return [...state.files.keys()].map((n) => ({ name: n }));
      case "net.fetch": {
        const path = args[0].replace("https://www.legendkeeper.com/api/v3/", "");
        state.requests.push(path);
        return json(answer(path));
      }
      default: throw new Error(name);
    }
  };
  const file = (name) => (state.files.has(name) ? read(state.files.get(name)) : undefined);
  return { state, call, file };
}

const page = (id, updatedAt, documents = [{ id: `${id}-doc`, type: "page", updatedAt }], parentId = null) => ({ id, updatedAt, parentId, documents });

describe("sync helpers", () => {
  it("leaves out templates at any depth, and doesn't hang on a parent loop", () => {
    const items = [{ id: "a" }, { id: "t", parentId: "templates" }, { id: "t2", parentId: "t" }, { id: "b", parentId: "a" }];
    expect(withoutTemplates(items).map((i) => i.id)).toEqual(["a", "b"]);
    expect(withoutTemplates([{ id: "x", parentId: "y" }, { id: "y", parentId: "x" }]).map((i) => i.id)).toEqual(["x", "y"]);
  });

  it("finds every page mentioned, linked, collected or on a map, but itself", () => {
    const p = {
      resource: { id: "me", properties: [{ kind: "resourceLink", items: [{ resourceId: "ally" }] }] },
      maps: { atlas: { features: [{ type: "pin", linkedResourceId: "harbour" }] } },
      timelines: { history: { lanes: [], events: [{ name: "Siege", uri: "lk://resources/veizla/docs/main" }] } },
      boards: {},
      blocks: {
        doc: { blocks: [
          { kind: "paragraph", content: [{ mention: { resourceId: "mill" } }, { mention: { resourceId: "me" } }] },
          { kind: "secret", children: [{ kind: "paragraph", content: [{ mention: { resourceId: "cult" } }] }] },
          { kind: "resourceCollection", items: [{ resourceId: "mill" }] },
        ] },
      },
    };
    expect(linksOf(p)).toEqual(["ally", "cult", "harbour", "mill", "veizla"]);
  });

  it("downloads a page that changed or misses a tab's data", () => {
    const listed = { updatedAt: "1", documents: [{ id: "m", type: "map" }] };
    expect(needsDownload(undefined, listed)).toBe(true);
    expect(needsDownload({ updatedAt: "1", has: ["m"] }, listed)).toBe(false);
    expect(needsDownload({ updatedAt: "0", has: ["m"] }, listed)).toBe(true);
    expect(needsDownload({ updatedAt: "1", has: [] }, listed)).toBe(true);
  });

  it("sees a page as current while it and every tab keep their dates", () => {
    const cached = { updatedAt: "1", documents: [{ id: "a", updatedAt: "1" }, { id: "b", updatedAt: "1" }] };
    expect(stamps(cached)).toBe(stamps(structuredClone(cached)));
    expect(stamps(cached)).not.toBe(stamps({ ...cached, documents: [{ id: "a", updatedAt: "1" }, { id: "b", updatedAt: "2" }] }));
    expect(stamps(cached)).not.toBe(stamps({ ...cached, documents: [...cached.documents, { id: "c" }] }));
    expect(stamps(cached)).not.toBe(stamps({ ...cached, updatedAt: "2" }));
  });
});

describe("syncing a world", () => {
  it("downloads every page, then only what changed, and drops pages gone from LegendKeeper", async () => {
    const lk = {
      pages: {
        a: page("a", "1"),
        b: page("b", "1", [{ id: "atlas", type: "map" }, { id: "secret-map", type: "map" }]),
        t: page("t", "1", [], "templates"),
      },
      docs: {
        "resources/a/docs/a-doc/blocks": { blocks: [{ kind: "paragraph", content: [{ mention: { resourceId: "b" } }] }] },
        "resources/b/docs/atlas": { mapImage: { url: "https://assets.legendkeeper.com/m.jpg" } },
        "resources/b/docs/atlas/features": { data: [{ linkedResourceId: "a" }] },
      },
    };
    const { state, call, file } = fake(lk);
    await syncWorld(call, "c");
    expect(file("c.tree.json").map((i) => i.id)).toEqual(["a", "b"]); // no template
    expect(file("c.page.a.json").blocks["a-doc"].blocks).toHaveLength(1);
    expect(Object.keys(file("c.page.b.json").maps)).toEqual(["atlas"]); // the map this key can't read is left out
    expect(file("c.index.json").a.links).toEqual(["b"]);
    expect(file("c.calendars.json")).toEqual([{ id: "cal" }]);
    expect(file("c.search.json").a).toMatchObject({ id: "c:a", campaign: "c", state: "p=a" });
    expect(state.stored.worlds.c).toMatchObject({ name: "Eberron", homeId: "home" });
    expect(state.stored.worlds.c.syncedAt).toBeGreaterThan(0);

    // a edited, b deleted, c new: only a and c are downloaded.
    lk.pages.a = page("a", "2");
    delete lk.pages.b;
    lk.pages.c = page("c", "1");
    lk.docs["resources/c/docs/c-doc/blocks"] = { blocks: [] };
    state.requests = [];
    await syncWorld(call, "c");
    expect(state.requests.filter((r) => /^projects\/p\/resources\/[^/?]+$/.test(r)).sort()).toEqual(["projects/p/resources/a", "projects/p/resources/c"]);
    expect(file("c.page.b.json")).toBeUndefined();
    expect(Object.keys(file("c.index.json")).sort()).toEqual(["a", "c"]);
    expect(Object.keys(file("c.search.json")).sort()).toEqual(["a", "c"]); // search entries follow the pages
  });

  it("downloads unchanged pages again with all, or only the pages asked for", async () => {
    const lk = { pages: { a: page("a", "1"), b: page("b", "1") }, docs: { "resources/a/docs/a-doc/blocks": { blocks: [] }, "resources/b/docs/b-doc/blocks": { blocks: [] } } };
    const { state, call, file } = fake(lk);
    await syncWorld(call, "c");
    const pagesAsked = () => state.requests.filter((r) => /^projects\/p\/resources\/[^/?]+$/.test(r)).sort();
    state.requests = [];
    await syncWorld(call, "c", { all: true });
    expect(pagesAsked()).toEqual(["projects/p/resources/a", "projects/p/resources/b"]);

    lk.docs["resources/b/docs/b-doc/blocks"] = { blocks: [{ kind: "paragraph", content: [{ text: "New" }] }] };
    state.requests = [];
    await refreshPages(call, "c", ["b", "../x"]);
    expect(pagesAsked()).toEqual(["projects/p/resources/b"]);
    expect(file("c.page.b.json").blocks["b-doc"].blocks).toHaveLength(1);
    expect(file("c.search.json").b.text).toContain("New");
    expect(Object.keys(file("c.index.json")).sort()).toEqual(["a", "b"]);
  });

  it("skips a page deleted after the list was read", async () => {
    const lk = { pages: { a: page("a", "1"), b: page("b", "1") }, docs: { "resources/b/docs/b-doc/blocks": {} }, gone: ["a"] };
    const { call, file } = fake(lk);
    await syncWorld(call, "c");
    expect(file("c.page.a.json")).toBeUndefined();
    expect(file("c.page.b.json")).toBeDefined();
    expect(file("c.tree.json")).toHaveLength(2);
  });

  it("keeps the pages it got when cancelled", async () => {
    const lk = { pages: { a: page("a", "1"), b: page("b", "1") }, docs: { "resources/a/docs/a-doc/blocks": {}, "resources/b/docs/b-doc/blocks": {} } };
    const { call, file } = fake(lk);
    const cancel = { cancelled: false };
    const stages = [];
    const run = syncWorld(call, "c", { cancel, onProgress: (p) => (stages.push(p), p.stage === "pages" && p.done === 1 && (cancel.cancelled = true)) });
    await expect(run).rejects.toThrow("cancelled");
    expect(file("c.page.a.json")).toBeDefined();
    expect(file("c.page.b.json")).toBeUndefined();
    expect(Object.keys(file("c.index.json"))).toEqual(["a"]);
    expect(file("c.tree.json")).toBeUndefined(); // the tree is written once the sync completes
  });

  it("asks for a campaign's key first", async () => {
    const { call } = fake({ pages: {}, docs: {} });
    await expect(syncWorld(call, "other")).rejects.toThrow("Settings → Integrations");
  });
});

describe("checking one page", () => {
  it("downloads it again only when it or a tab changed, or when forced", async () => {
    const lk = { pages: { a: page("a", "1") }, docs: { "resources/a/docs/a-doc/blocks": { blocks: [] } } };
    const { state, call } = fake(lk);
    expect(await checkPage(call, "c", "a")).not.toBeNull();
    expect(await checkPage(call, "c", "a")).toBeNull();
    lk.pages.a = page("a", "1", [{ id: "a-doc", type: "page", updatedAt: "2" }]);
    expect((await checkPage(call, "c", "a")).resource.documents[0].updatedAt).toBe("2");
    expect(await checkPage(call, "c", "a", { force: true })).not.toBeNull();
    await expect(checkPage(call, "c", "../x")).rejects.toThrow("not a LegendKeeper page id");
    expect(state.files.has("c.index.json")).toBe(true);
  });
});
