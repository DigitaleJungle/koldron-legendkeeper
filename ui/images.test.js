import { describe, expect, it } from "vitest";
import { imageFile } from "./images.js";

describe("pictures", () => {
  it("keeps only pictures from LegendKeeper's own host, under a stable name", () => {
    const a = imageFile("c", "https://assets.legendkeeper.com/x/b0b0a5b9.JPG");
    expect(a).toEqual({ name: expect.stringMatching(/^c\.img\.[0-9a-f]{16}\.jpg$/), type: "image/jpeg" });
    expect(imageFile("c", "https://assets.legendkeeper.com/x/b0b0a5b9.JPG")).toEqual(a);
    expect(imageFile("c", "https://assets.legendkeeper.com/other.png").name).not.toBe(a.name);
    for (const bad of ["http://assets.legendkeeper.com/a.jpg", "https://evil.example/a.jpg", "https://assets.legendkeeper.com.evil.example/a.jpg", "https://assets.legendkeeper.com/a.svg", "not a url"]) {
      expect(imageFile("c", bad)).toBeNull();
    }
  });
});
