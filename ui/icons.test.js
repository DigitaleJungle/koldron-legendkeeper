import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { iconChar, iconName } from "./maps.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf-8"));
const codes = read("./vendor/tabler/codes.json");
// The mapping file as it ships.
const file = read("./icon-mapping.json");

describe("map pin icons", () => {
  it("has Tabler's outline icons with their codes", () => {
    expect(codes.anchor).toBe(0xeb76);
    expect(codes["building-castle"]).toBe(0xed88);
    expect(Object.keys(codes).length).toBeGreaterThan(5000);
  });

  it("reads LegendKeeper's names, then the mapping", () => {
    const mapping = { mountains: "mountain", castle: "building-castle" };
    expect(iconName("fas fa-flag", mapping)).toBe("flag");
    expect(iconName("fa-solid fa-gem", mapping)).toBe("gem");
    expect(iconName("anchor", mapping)).toBe("anchor");
    expect(iconName("mountains", mapping)).toBe("mountain");
    expect(iconName("fas fa-castle", mapping)).toBe("building-castle");
    expect(iconName("constructor", mapping)).toBe("constructor");
    expect(iconName('flag" onmouseover="x', mapping)).toBeNull();
    expect(iconName(undefined, mapping)).toBeNull();
  });

  it("only maps to icons Tabler really has (the shipped file)", () => {
    const icons = Object.entries(file).filter(([key]) => !key.startsWith("_"));
    expect(icons.length).toBeGreaterThan(0);
    const wrong = icons.filter(([, name]) => typeof name !== "string" || !Object.hasOwn(codes, name));
    expect(wrong).toEqual([]);
  });

  it("gives the font character, or nothing when Tabler has no icon", () => {
    expect(iconChar("anchor", codes, {})).toBe(String.fromCodePoint(0xeb76));
    expect(iconChar("castle", codes, file)).toBe(String.fromCodePoint(0xed88));
    expect(iconChar("no-such-icon-anywhere", codes, {})).toBeNull();
    expect(iconChar("constructor", codes, {})).toBeNull();
  });
});
