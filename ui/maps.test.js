import { describe, expect, it } from "vitest";
import { dashArray, labelSize, mapLink, nativeZoom, safeColor, shownAs, textElement, tileTemplate, visibility, visibleAt } from "./maps.js";

describe("LegendKeeper maps", () => {
  it("reads the page and tab a feature links to", () => {
    expect(mapLink("lk://resources/k3x9abcd")).toEqual({ page: "k3x9abcd", doc: undefined });
    expect(mapLink("lk://resources/k3x9abcd/docs/m1")).toEqual({ page: "k3x9abcd", doc: "m1" });
    expect(mapLink("lk://documents/m1")).toBeNull();
    expect(mapLink("https://example.com")).toBeNull();
    expect(mapLink("lk://resources/../x")).toBeNull();
    expect(mapLink(undefined)).toBeNull();
  });

  it("turns line styles into dash patterns", () => {
    expect(dashArray("solid", 2)).toBeUndefined();
    expect(dashArray("dashed", 2)).toBe("6 4");
    expect(dashArray("dotted", 2)).toBe("2 4");
  });

  it("only lets plain hex colours into the map's markup", () => {
    expect(safeColor("#A7A7A7", "#000")).toBe("#A7A7A7");
    expect(safeColor('red"><img src=x onerror=alert(1)>', "#000")).toBe("#000");
    expect(safeColor("url(evil)", "#000")).toBe("#000");
    expect(safeColor(undefined, "#000")).toBe("#000");
  });

  it("only loads map tiles from LegendKeeper over https", () => {
    const own = "https://tiles.legendkeeper.com/v2/{z}/{x}/{y}/7b7c.jpg";
    expect(tileTemplate(own)).toBe(own);
    expect(tileTemplate("http://tiles.legendkeeper.com/{z}/{x}/{y}.jpg")).toBeNull();
    expect(tileTemplate("https://evil.example/{z}/{x}/{y}.jpg")).toBeNull();
    expect(tileTemplate("https://tiles.legendkeeper.com/plain.jpg")).toBeNull();
    expect(tileTemplate("https://assets.legendkeeper.com/{z}/{x}/{y}.jpg")).toBeNull(); // only the host the addon may fetch
    expect(tileTemplate(null)).toBeNull();
  });

  it("hands names to the map as text, never as markup", () => {
    const made = [];
    const doc = { createElement: () => (made.push({}), made[made.length - 1]) };
    const name = '<img src=x onerror="alert(1)">';
    const el = textElement(name, doc);
    expect(el.textContent).toBe(name);
    expect(el.innerHTML).toBeUndefined();
  });

  it("shows a feature only in its share of the zoom range", () => {
    // Zoom range 2 to 10: 0.25 is zoom 4, 0.75 is zoom 8.
    expect(visibleAt(undefined, 2, 2, 10)).toBe(true);
    expect(visibleAt([0.25, 0.75], 3, 2, 10)).toBe(false);
    expect(visibleAt([0.25, 0.75], 4, 2, 10)).toBe(true);
    expect(visibleAt([0.25, 0.75], 8, 2, 10)).toBe(true);
    expect(visibleAt([0.25, 0.75], 9, 2, 10)).toBe(false);
    expect(visibleAt([0.75, 1], 10, 2, 10)).toBe(true);
    expect(visibleAt([0.25, 0.75], 5, 4, 4)).toBe(true);
  });

  it("reads name, fill and line visibility as LegendKeeper sets it, else its default", () => {
    expect(visibility("always", "hover")).toBe("always");
    expect(visibility("never", "always")).toBe("never");
    expect(visibility(undefined, "hover")).toBe("hover");
    expect(visibility("sometimes", "always")).toBe("always");
  });

  it("takes only the size of a name from LegendKeeper", () => {
    expect(labelSize("large")).toBe("lg");
    expect(labelSize("small")).toBe("sm");
    expect(labelSize("3xl")).toBe("2xl");
    expect(labelSize(undefined)).toBe("md");
    expect(labelSize("enormous")).toBe("md");
  });

  it("shows a synced feature with its page's name and look, else its own", () => {
    const midhaven = {
      name: "",
      iconGlyph: "book-open-cover",
      iconColor: "#3b82f6",
      iconShape: "none",
      inherited: { name: "Midhaven", iconGlyph: "anchor", iconColor: "#FFFFFF", iconShape: "none" },
    };
    expect(shownAs({ ...midhaven, isSynced: true })).toEqual({ name: "Midhaven", iconGlyph: "anchor", iconColor: "#FFFFFF", iconShape: "none" });
    expect(shownAs({ ...midhaven, isSynced: false })).toEqual({ name: "Midhaven", iconGlyph: "book-open-cover", iconColor: "#3b82f6", iconShape: "none" });
    expect(shownAs({ name: "Cybaldyr", isSynced: true, inherited: { name: "Citystate of Cybaldyr" } }).name).toBe("Citystate of Cybaldyr");
    expect(shownAs({ name: "The Tanner", iconGlyph: "hammer-brush", isSynced: false, inherited: { iconGlyph: "user" } }).iconGlyph).toBe("hammer-brush");
    expect(shownAs({ iconGlyph: "flag" })).toEqual({ name: undefined, iconGlyph: "flag", iconColor: undefined, iconShape: undefined });
  });

  it("finds the zoom where the image shows at its own size", () => {
    expect(nativeZoom(256, 100)).toBe(0);
    expect(nativeZoom(4000, 3000)).toBe(4);
    expect(nativeZoom(100, 50)).toBe(0);
  });
});
