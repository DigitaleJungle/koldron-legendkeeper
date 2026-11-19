import { describe, expect, it } from "vitest";
import { pageText, publishSearch, searchEntry } from "./search.js";

const page = {
  resource: {
    id: "mill",
    name: "Kessler's Mill",
    tags: ["Location"],
    aliases: ["The Old Mill"],
    documents: [{ id: "main", name: "Main" }],
    properties: [{ kind: "keyValue", title: "Facts", rows: [{ key: "Owner", content: [{ text: "Old Kessler" }] }] }],
  },
  blocks: { main: { blocks: [{ kind: "paragraph", content: [{ text: "The wheel " }, { text: "creaks", bold: true }] }, { kind: "secret", children: [{ kind: "paragraph", content: [{ text: "A cultist shrine." }] }] }] } },
  maps: { m: { image: { url: "https://assets.legendkeeper.com/m.jpg" }, features: [{ type: "pin", name: "Harbour" }] } },
  timelines: { t: { lanes: [], events: [{ name: "The great fire", formattedStart: "11 Jan 330" }] } },
  boards: { b: { shapes: [{ type: "note", props: { text: "Meets the cult at midnight" } }] } },
};

describe("search entries", () => {
  it("take every text a reader sees, secrets included, but no addresses", () => {
    const text = pageText(page);
    for (const part of ["Main", "Facts", "Owner", "Old Kessler", "The wheel", "creaks", "A cultist shrine.", "Harbour", "The great fire", "11 Jan 330", "Meets the cult at midnight"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("https://");
  });

  it("are found by name, tags and aliases, open the page, and stay within Koldron's limits", () => {
    const e = searchEntry("c1", page);
    expect(e).toMatchObject({ id: "c1:mill", name: "Kessler's Mill", tags: ["Location", "The Old Mill"], state: "p=mill", campaign: "c1" });
    const long = searchEntry("c1", { resource: { id: "x", name: "N".repeat(600), tags: Array.from({ length: 60 }, (_, i) => `t${i}`) }, blocks: { d: { blocks: [{ kind: "paragraph", content: [{ text: "w ".repeat(15_000) }] }] } } });
    expect([[...long.name].length, long.tags.length, [...long.text].length, [...long.summary].length]).toEqual([500, 50, 20_000, 300]);
  });

  it("are sent for every linked campaign at once", async () => {
    const sent = [];
    const files = { "a.search.json": { p1: { id: "a:p1" } }, "b.search.json": { p2: { id: "b:p2" }, p3: { id: "b:p3" } } };
    const call = async (name, value) => {
      if (name === "storage.get") return { worlds: { a: {}, b: {} } };
      if (name === "search.setEntries") return void sent.push(value);
    };
    await publishSearch(call, async (_call, file) => files[file] ?? null);
    expect(sent[0].map((e) => e.id)).toEqual(["a:p1", "b:p2", "b:p3"]);
  });
});
