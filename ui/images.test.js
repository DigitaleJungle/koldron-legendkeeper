import { describe, expect, it } from "vitest";
import { imageFile, keepImage, mapPicture, pagePicture } from "./images.js";

describe("a page's picture", () => {
  it("is its first sidebar image, else its banner", () => {
    const both = { properties: [{ kind: "image", url: "" }, { kind: "image", url: "https://a/side.jpg" }], banner: { enabled: true, url: "https://a/banner.jpg" } };
    expect(pagePicture(both)).toBe("https://a/side.jpg");
    expect(pagePicture({ properties: [], banner: { enabled: true, url: "https://a/banner.jpg" } })).toBe("https://a/banner.jpg");
    expect(pagePicture({ banner: { enabled: false, url: "https://a/banner.jpg" } })).toBeNull();
  });
});

describe("keeping a map image", () => {
  it("downloads once, skips one already kept, retries after a network error, not after a refused save", async () => {
    const calls = [];
    let net = "fail";
    const call = async (name, ...args) => {
      calls.push(name);
      if (name === "storage.listFiles") return [{ name: imageFile("c", "https://assets.legendkeeper.com/kept.jpg").name }];
      if (name === "net.fetch") {
        if (net === "fail") throw new Error("offline");
        return new ArrayBuffer(4);
      }
      if (name === "storage.putFile") throw new Error("too big");
    };
    await keepImage(call, "c", "https://assets.legendkeeper.com/kept.jpg");
    expect(calls).toEqual(["storage.listFiles"]);

    await expect(keepImage(call, "c", "https://assets.legendkeeper.com/big.jpg")).rejects.toThrow("offline");
    net = "ok";
    await expect(keepImage(call, "c", "https://assets.legendkeeper.com/big.jpg")).rejects.toThrow("too big");
    calls.length = 0;
    await keepImage(call, "c", "https://assets.legendkeeper.com/big.jpg");
    expect(calls).toEqual([]);
  });
});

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

describe("a page's map picture", () => {
  it("is the image of its first map tab, in tab order", () => {
    const resource = { documents: [{ id: "b", type: "map", rank: "b" }, { id: "t", type: "page", rank: "0" }, { id: "a", type: "map", rank: "a" }] };
    const maps = { a: { image: { url: "https://x/a.jpg" } }, b: { image: { url: "https://x/b.jpg" } } };
    expect(mapPicture({ resource, maps })).toBe("https://x/a.jpg");
    expect(mapPicture({ resource, maps: { a: { image: { tiles: {} } } } })).toBeNull();
    expect(mapPicture({ resource: { documents: [{ id: "t", type: "page" }] }, maps })).toBeNull();
    expect(mapPicture(null)).toBeNull();
  });
});
