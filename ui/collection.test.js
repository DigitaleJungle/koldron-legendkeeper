import { describe, expect, it } from "vitest";
import { buildTree } from "./tree.js";
import { select } from "./collection.js";

const page = (id, parentId, rank, tags = []) => ({ id, name: id, parentId, rank, tags, aliases: [], documents: [] });

const tree = buildTree([
  page("world", null, "a"),
  page("kaemore", "world", "a", ["Continent"]),
  page("onkah", "world", "b", ["Continent", "Visited"]),
  page("s1", null, "b", ["Session", "Session 1"]),
  page("s2", null, "c", ["session"]),
]);
const ids = (found) => found?.map((i) => i.id) ?? null;

describe("LegendKeeper collections", () => {
  it("selects by tags, exactly and in tree order", () => {
    expect(ids(select(tree, { filterType: "tag", operator: "has_all", tags: ["Continent"] }, "world"))).toEqual(["kaemore", "onkah"]);
    expect(ids(select(tree, { filterType: "tag", operator: "has_all", tags: ["Continent", "Visited"] }, "world"))).toEqual(["onkah"]);
    expect(ids(select(tree, { filterType: "tag", operator: "has_any", tags: ["Visited", "Session"] }, "world"))).toEqual(["onkah", "s1"]);
    expect(ids(select(tree, { filterType: "tag", operator: "has_none", tags: ["Continent", "Session", "session"] }, "world"))).toEqual(["world"]);
    expect(ids(select(tree, { filterType: "tag", operator: "has_all", tags: [] }, "world"))).toEqual([]);
  });

  it("selects children of the page itself, and by id", () => {
    expect(ids(select(tree, { filterType: "field", field: "parentId", operator: "equals", value: "$self" }, "world"))).toEqual(["kaemore", "onkah"]);
    expect(ids(select(tree, { filterType: "id", operator: "in", ids: ["s2", "$self"] }, "s1"))).toEqual(["s1", "s2"]);
  });

  it("combines filters", () => {
    const filter = {
      filterType: "composite",
      operator: "and",
      filters: [
        { filterType: "tag", operator: "has_all", tags: ["Continent"] },
        { filterType: "composite", operator: "not", filters: [{ filterType: "tag", operator: "has_any", tags: ["Visited"] }] },
      ],
    };
    expect(ids(select(tree, filter, "world"))).toEqual(["kaemore"]);
  });

  it("selects backlinks once the links are known", () => {
    const backlinks = { filterType: "field", scope: "edges", field: "targetId", operator: "equals", value: "$self" };
    expect(select(tree, backlinks, "world")).toBeNull();
    expect(ids(select(tree, backlinks, "world", { s1: ["world", "onkah"], s2: ["onkah"], kaemore: ["world"] }))).toEqual(["kaemore", "s1"]);
  });

  it("gives up on filters it can't work out", () => {
    expect(select(tree, { filterType: "property", operator: "equals" }, "world")).toBeNull();
    expect(select(tree, { filterType: "composite", operator: "or", filters: [{ filterType: "text", operator: "contains" }] }, "world")).toBeNull();
  });
});
