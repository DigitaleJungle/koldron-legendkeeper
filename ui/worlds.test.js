import { describe, expect, it } from "vitest";
import { applyKeys, linkWorld, setLink, unlink, updateData } from "./worlds.js";

describe("updating saved data", () => {
  it("runs changes one after another, so neither undoes the other", async () => {
    let stored = { worlds: { c: { syncedAt: null } } };
    const call = async (name, value) => {
      await new Promise((done) => setTimeout(done, 1)); // every call takes a moment, so unordered changes would overlap
      if (name === "storage.get") return structuredClone(stored);
      if (name === "storage.set") stored = value;
    };
    await Promise.all([
      updateData(call, (d) => (d.worlds.c.syncedAt = 5)),
      updateData(call, (d) => (d.lastPage = { c: "mill" })),
    ]);
    expect([stored.worlds.c.syncedAt, stored.lastPage]).toEqual([5, { c: "mill" }]);
  });
});

describe("linked worlds", () => {
  it("keeps the sync of the same world and starts afresh for another", () => {
    const before = { projectId: "p1", name: "Old", syncedAt: 5, homeId: "h" };
    expect(linkWorld(before, { projectId: "p1", name: "New" })).toEqual({ world: { projectId: "p1", name: "New", syncedAt: 5, homeId: "h" }, clear: false });
    expect(linkWorld(before, { projectId: "p2", name: "Other" })).toEqual({ world: { projectId: "p2", name: "Other", syncedAt: null, homeId: null }, clear: true });
    expect(linkWorld(undefined, { projectId: "p1", name: "W" }).clear).toBe(false);
  });

  it("unlinks one campaign only", () => {
    const data = { worlds: { a: 1, b: 2 }, pins: { a: ["x"] }, lastPage: { b: "y" }, links: { a: { "npc:n": "p" } }, other: true };
    expect(unlink(data, "a")).toEqual({ worlds: { b: 2 }, pins: {}, lastPage: { b: "y" }, links: {}, other: true });
  });

  it("links an NPC or location to a page, and unlinks it", () => {
    const data = { links: { b: { "npc:n": "q" } } };
    setLink(data, "a", "npc", "n", "p");
    setLink(data, "a", "location", "l", "r");
    setLink(data, "a", "location", "l", null);
    expect(data.links).toEqual({ a: { "npc:n": "p" }, b: { "npc:n": "q" } });
  });
});

describe("saving keys", () => {
  /** A fake Koldron: storage, secrets and files, with `secrets.set` failing for the campaigns in `refuse`, and
   *  `storage.deleteFile` failing with `locked`. */
  function fake(stored, refuse = [], locked = false) {
    const state = { stored, secrets: {}, files: ["a.page.1.json", "a-2.page.1.json", "b.tree.json"] };
    const call = async (name, ...args) => {
      if (name === "storage.get") return state.stored;
      if (name === "storage.set") return void (state.stored = args[0]);
      if (name === "secrets.set") {
        if (refuse.some((c) => args[0] === `key-${c}`)) throw new Error("keychain refused");
        return void (state.secrets[args[0]] = args[1]);
      }
      if (name === "secrets.delete") return void delete state.secrets[args[0]];
      if (name === "storage.listFiles") return state.files.map((n) => ({ name: n }));
      if (name === "storage.deleteFile" && locked) throw new Error("file locked");
      if (name === "storage.deleteFile") return void (state.files = state.files.filter((n) => n !== args[0]));
      throw new Error(name);
    };
    return { state, call };
  }

  it("saves each campaign fully before the next, so a refused key leaves the others right", async () => {
    const { state, call } = fake({ worlds: { a: { projectId: "old", name: "Old", syncedAt: 1, homeId: null } } }, ["b"]);
    const added = [
      { campaign: "a", key: "ka", world: { projectId: "new", name: "New" } },
      { campaign: "b", key: "kb", world: { projectId: "pb", name: "B" } },
    ];
    await expect(applyKeys(call, added, [])).rejects.toThrow("keychain refused");
    expect(state.secrets).toEqual({ "key-a": "ka" });
    expect(state.stored.worlds.a).toEqual({ projectId: "new", name: "New", syncedAt: null, homeId: null });
    expect(state.files).toEqual(["a-2.page.1.json", "b.tree.json"]); // only a's old world went, not a-2's
  });

  it("keeps a new key and its world together when old pages can't be deleted", async () => {
    const { state, call } = fake({ worlds: { a: { projectId: "old", name: "Old", syncedAt: 1, homeId: null } } }, [], true);
    await expect(applyKeys(call, [{ campaign: "a", key: "ka", world: { projectId: "new", name: "New" } }], [])).rejects.toThrow("file locked");
    expect(state.secrets).toEqual({ "key-a": "ka" });
    expect(state.stored.worlds.a.projectId).toBe("new");

    state.secrets["key-b"] = "kb";
    state.stored.worlds.b = { projectId: "pb" };
    await expect(applyKeys(call, [], ["b"])).rejects.toThrow("file locked");
    expect([state.secrets["key-b"], state.stored.worlds.b]).toEqual([undefined, undefined]);
  });

  it("removes a key with its downloads and world", async () => {
    const { state, call } = fake({ worlds: { b: { projectId: "pb" } }, pins: { b: ["x"] } });
    state.secrets["key-b"] = "kb";
    await applyKeys(call, [], ["b"]);
    expect([state.secrets, state.stored.worlds, state.stored.pins, state.files]).toEqual([{}, {}, {}, ["a.page.1.json", "a-2.page.1.json"]]);
  });
});
