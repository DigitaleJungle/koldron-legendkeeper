// A LegendKeeper board (tldraw 3.9 records) worked out for drawing: which shapes are on the board's page, in drawing
// order, where each one really is (a shape inside a frame or group is placed relative to it), where arrows start and
// end (an end attached to a shape follows that shape), and how much room it all takes.

// A board is `{ pages, shapes, bindings, assets }` of tldraw records as LegendKeeper sends them; a placed shape is a
// record with `x`, `y` and `rotation` (radians) where it really is on the page, after its parents'.

const byIndex = (a, b) => ((a.index ?? "") < (b.index ?? "") ? -1 : (a.index ?? "") > (b.index ?? "") ? 1 : 0);
const num = (v, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** The shapes of the board's first page (the app shows one page per board), parents before their children, siblings
 * in tldraw's order, each placed on the page. */
export function placeShapes(board) {
  const page = [...(board.pages ?? [])].sort(byIndex)[0]?.id;
  const children = new Map();
  for (const s of board.shapes ?? []) children.set(s.parentId ?? "", [...(children.get(s.parentId ?? "") ?? []), s]);
  const out = [];
  const seen = new Set();
  const walk = (parent, origin) => {
    for (const s of [...(children.get(parent) ?? [])].sort(byIndex)) {
      if (seen.has(s.id)) continue; // a loop in bad data
      seen.add(s.id);
      const cos = Math.cos(origin.rotation);
      const sin = Math.sin(origin.rotation);
      const x = origin.x + num(s.x) * cos - num(s.y) * sin;
      const y = origin.y + num(s.x) * sin + num(s.y) * cos;
      const placed = { ...s, x, y, rotation: origin.rotation + num(s.rotation) };
      out.push(placed);
      walk(s.id, placed);
    }
  };
  if (page) walk(page, { x: 0, y: 0, rotation: 0 });
  return out;
}

/** A point given in a shape's own space, on the page. */
export function toPage(shape, px, py) {
  const cos = Math.cos(shape.rotation);
  const sin = Math.sin(shape.rotation);
  return { x: shape.x + px * cos - py * sin, y: shape.y + px * sin + py * cos };
}

/** A shape's width and height (lines and drawings take theirs from their points). */
export function sizeOf(s) {
  const p = s.props ?? {};
  if (s.type === "note") return { w: 200 * num(p.scale, 1), h: (200 + num(p.growY)) * num(p.scale, 1) };
  if (s.type === "geo") return { w: num(p.w, 100), h: num(p.h, 100) + num(p.growY) };
  return { w: num(p.w), h: num(p.h) };
}

/** Where an arrow starts and ends on the page: an end attached to a shape (a binding) sits at its anchor on that shape,
 * else at the arrow's own point. */
export function arrowEnds(arrow, board, placed) {
  const p = arrow.props ?? {};
  const own = (key) => {
    const pt = p[key] ?? {};
    return toPage(arrow, num(pt.x), num(pt.y));
  };
  const bound = (terminal) => {
    const b = (board.bindings ?? []).find((r) => r.type === "arrow" && r.fromId === arrow.id && r.props?.terminal === terminal);
    const target = b && placed.get(b.toId ?? "");
    if (!target) return null;
    const anchor = b.props?.normalizedAnchor ?? { x: 0.5, y: 0.5 };
    const { w, h } = sizeOf(target);
    return toPage(target, num(anchor.x, 0.5) * w, num(anchor.y, 0.5) * h);
  };
  return { start: bound("start") ?? own("start"), end: bound("end") ?? own("end") };
}

/** The room the drawing takes, `{ x, y, w, h }`, with a margin; a small square for an empty board. */
export function boardBounds(shapes, margin = 40) {
  const xs = [];
  const ys = [];
  for (const s of shapes) {
    const { w, h } = sizeOf(s);
    for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const pt = toPage(s, px, py);
      xs.push(pt.x);
      ys.push(pt.y);
    }
  }
  if (!xs.length) return { x: 0, y: 0, w: 200, h: 200 };
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;
  return { x, y, w: Math.max(...xs) + margin - x, h: Math.max(...ys) + margin - y };
}

// tldraw's named colours and sizes (its light theme), as the board draws them: the board's content, not the app's.
export const COLORS = {
  black: { solid: "#1d1d1d", light: "#e8e8e8" },
  grey: { solid: "#9fa8b2", light: "#eceef0" },
  "light-violet": { solid: "#e085f4", light: "#f5eafa" },
  violet: { solid: "#ae3ec9", light: "#ecdcf2" },
  blue: { solid: "#4465e9", light: "#dce1f8" },
  "light-blue": { solid: "#4ba1f1", light: "#ddedfa" },
  yellow: { solid: "#f1ac4b", light: "#f9f0e6" },
  orange: { solid: "#e16919", light: "#f8e2d4" },
  green: { solid: "#099268", light: "#d3e9e3" },
  "light-green": { solid: "#4cb05e", light: "#dbf0e0" },
  "light-red": { solid: "#f87777", light: "#f4dadb" },
  red: { solid: "#e03131", light: "#f4dadb" },
  white: { solid: "#ffffff", light: "#ffffff" },
};
export const colorOf = (name) => COLORS[typeof name === "string" ? name : ""] ?? COLORS.black;
export const STROKE = { s: 2, m: 3.5, l: 5, xl: 10 };
export const FONT = { s: 18, m: 24, l: 36, xl: 44 };
