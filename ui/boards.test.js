import { describe, expect, it } from "vitest";
import { arrowEnds, boardBounds, colorOf, placeShapes } from "./boards.js";

const board = {
  pages: [
    { id: "page:b", index: "a2" },
    { id: "page:a", index: "a1" },
  ],
  shapes: [
    { id: "shape:frame", type: "frame", parentId: "page:a", index: "a1", x: 100, y: 50, rotation: 0, props: { w: 400, h: 300 } },
    { id: "shape:card", type: "geo", parentId: "shape:frame", index: "a1", x: 20, y: 30, rotation: 0, props: { w: 100, h: 60 } },
    { id: "shape:arrow", type: "arrow", parentId: "page:a", index: "a2", x: 0, y: 0, rotation: 0, props: { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } } },
    { id: "shape:elsewhere", type: "text", parentId: "page:b", index: "a1", x: 0, y: 0, props: {} },
  ],
  bindings: [{ id: "binding:1", type: "arrow", fromId: "shape:arrow", toId: "shape:card", props: { terminal: "end", normalizedAnchor: { x: 0.5, y: 0.5 } } }],
};

describe("LegendKeeper boards", () => {
  it("draws the first page only, parents before children, a shape in a frame placed by the frame", () => {
    const placed = placeShapes(board);
    expect(placed.map((s) => s.id)).toEqual(["shape:frame", "shape:card", "shape:arrow"]);
    expect(placed[1]).toMatchObject({ x: 120, y: 80 });
  });

  it("turns a child with its rotated parent", () => {
    const turned = placeShapes({
      pages: [{ id: "page:a" }],
      shapes: [
        { id: "shape:p", parentId: "page:a", x: 0, y: 0, rotation: Math.PI / 2 },
        { id: "shape:c", parentId: "shape:p", x: 10, y: 0, rotation: 0 },
      ],
    });
    expect(turned[1].x).toBeCloseTo(0);
    expect(turned[1].y).toBeCloseTo(10);
    expect(turned[1].rotation).toBeCloseTo(Math.PI / 2);
  });

  it("ends an attached arrow at its anchor on the shape, else at its own point", () => {
    const placed = placeShapes(board);
    const arrow = placed.find((s) => s.id === "shape:arrow");
    const ends = arrowEnds(arrow, board, new Map(placed.map((s) => [s.id, s])));
    expect(ends.start).toEqual({ x: 0, y: 0 });
    expect(ends.end).toEqual({ x: 170, y: 110 });
  });

  it("measures the drawing with a margin, and names colours safely", () => {
    const b = boardBounds(placeShapes(board), 10);
    expect(b).toEqual({ x: -10, y: -10, w: 520, h: 370 });
    expect(boardBounds([])).toEqual({ x: 0, y: 0, w: 200, h: 200 });
    expect(colorOf("blue").solid).toBe("#4465e9");
    expect(colorOf("not-a-colour")).toBe(colorOf("black"));
  });
});
