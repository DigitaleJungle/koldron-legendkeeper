import { describe, expect, it } from "vitest";
import { ancestors, buildTree, matching, startPage } from "./tree.js";

const page = (id, parentId, rank, name = id, aliases = []) => ({ id, name, parentId, rank, tags: [], aliases, documents: [] });

const items = [
  page("loc", null, "b", "Locations"),
  page("atlas", null, "a", "Atlas"),
  page("thorn", "loc", "a", "Thornwood"),
  page("bridge", "thorn", "b", "Thornwood Bridge"),
  page("mill", "thorn", "a", "Kessler's Mill", ["The Old Mill"]),
  page("orphan", "gone", "c", "Café Orphan"),
];

describe("LegendKeeper tree", () => {
  it("orders siblings by rank as plain strings, with unlisted parents at the top", () => {
    const tree = buildTree(items);
    expect(tree.children.get("").map((i) => i.id)).toEqual(["atlas", "loc", "orphan"]);
    expect(tree.children.get("thorn").map((i) => i.id)).toEqual(["mill", "bridge"]);
  });

  it("lists ancestors from the top down", () => {
    expect(ancestors(buildTree(items), "bridge").map((i) => i.id)).toEqual(["loc", "thorn"]);
  });

  it("filters on names and aliases, ignoring case and accents, in tree order", () => {
    const tree = buildTree(items);
    expect(matching(tree, "thornwood").map((i) => i.id)).toEqual(["thorn", "bridge"]);
    expect(matching(tree, "old mill").map((i) => i.id)).toEqual(["mill"]);
    expect(matching(tree, "cafe").map((i) => i.id)).toEqual(["orphan"]);
  });

  it("survives a parent loop", () => {
    const tree = buildTree([page("a", "b", "a"), page("b", "a", "b")]);
    expect(ancestors(tree, "a").map((i) => i.id)).toEqual(["b"]);
  });

  it("opens on the last page read, else the home page, else the first top-level page", () => {
    const tree = buildTree(items);
    expect(startPage(tree, "mill", "loc")).toBe("mill");
    expect(startPage(tree, "deleted", "loc")).toBe("loc");
    expect(startPage(tree, null, null)).toBe("atlas");
    expect(startPage(buildTree([]), null, null)).toBe(null);
  });
});
