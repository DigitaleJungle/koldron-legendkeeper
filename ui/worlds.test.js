import { describe, expect, it } from "vitest";
import { linkWorld, unlink } from "./worlds.js";

describe("linked worlds", () => {
  it("keeps the sync of the same world and starts afresh for another", () => {
    const before = { projectId: "p1", name: "Old", syncedAt: 5, homeId: "h" };
    expect(linkWorld(before, { projectId: "p1", name: "New" })).toEqual({ world: { projectId: "p1", name: "New", syncedAt: 5, homeId: "h" }, clear: false });
    expect(linkWorld(before, { projectId: "p2", name: "Other" })).toEqual({ world: { projectId: "p2", name: "Other", syncedAt: null, homeId: null }, clear: true });
    expect(linkWorld(undefined, { projectId: "p1", name: "W" }).clear).toBe(false);
  });

  it("unlinks one campaign only", () => {
    const data = { worlds: { a: 1, b: 2 }, pins: { a: ["x"] }, lastPage: { b: "y" }, other: true };
    expect(unlink(data, "a")).toEqual({ worlds: { b: 2 }, pins: {}, lastPage: { b: "y" }, other: true });
  });
});
