// A LegendKeeper board tab (a tldraw drawing; port of DM Companion's BoardView.svelte), read-only, in two views the DM
// switches between (remembered): the board drawn as one picture to pan and zoom (in Leaflet, as maps are), and its
// images as a grid of tiles that open larger. Common shapes are drawn (images, notes, boxes and circles, text, frames,
// arrows, lines, drawing); others are left out. Everything from the world goes in as text or numbers, never markup.
//
// Images LegendKeeper hosts are fetched through Koldron and kept, so they show offline; images from other sites can't
// be shown (the page's policy blocks remote images), so their tiles stay empty.
import { arrowEnds, boardBounds, colorOf, FONT, placeShapes, sizeOf, STROKE } from "./boards.js";
import { imageUrl } from "./images.js";
import { loadLeaflet } from "./mapview.js";

const SVG = "http://www.w3.org/2000/svg";
const HTML = "http://www.w3.org/1999/xhtml";
// The board's own neutral colours for note text and frame outlines.
const TEXT_COLOR = "#1d1d1d";
const FRAME_COLOR = "#9fa8b2";

const str = (v, fallback = "") => (typeof v === "string" ? v : fallback);
const n = (v, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
function el(name, attrs) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Draws `board` into `container`. `call` is koldron.js's; `view` the view to start with ("board" or "images");
 *  `onView` hears the DM switching views. Returns a function that removes it. */
export function renderBoard(container, { call, campaign, board, view: startView, onView }) {
  let view = startView === "images" ? "images" : "board";
  let leaflet = null;
  let resized = null;
  let live = true;

  const shapes = placeShapes(board);
  const images = shapes.filter((s) => s.type === "image" && typeof s.props?.assetId === "string");
  /** An image asset as a URL the page can show, or null (not LegendKeeper's, or offline and not kept). */
  const sourceOf = (assetId) => {
    const src = board.assets?.find((a) => a.id === assetId)?.props?.src;
    return typeof src === "string" ? imageUrl(call, campaign, src).catch(() => null) : Promise.resolve(null);
  };

  /** Wrapped text in a box, as text: names and notes come from the world. */
  function textBox(text, w, hgt, size, color, align = "middle") {
    const box = el("foreignObject", { x: 0, y: 0, width: Math.max(w, 1), height: Math.max(hgt, 1) });
    const div = document.createElementNS(HTML, "div");
    div.className = `board-text align-${align === "start" ? "start" : align === "end" ? "end" : "middle"}`;
    div.style.fontSize = `${FONT[size] ?? FONT.m}px`;
    div.style.color = color;
    div.textContent = text;
    box.append(div);
    return box;
  }

  function drawShape(s, placed) {
    const p = s.props ?? {};
    const color = colorOf(p.color);
    const stroke = STROKE[str(p.size, "m")] ?? STROKE.m;
    const { w, h: hgt } = sizeOf(s);
    const g = el("g", { transform: `translate(${s.x} ${s.y}) rotate(${(s.rotation * 180) / Math.PI})`, opacity: n(s.opacity, 1) });
    const dash = p.dash === "dashed" ? `${stroke * 3} ${stroke * 2}` : p.dash === "dotted" ? `${stroke} ${stroke * 2}` : "";
    const fill = p.fill === "solid" ? color.solid : p.fill === "semi" || p.fill === "pattern" ? color.light : "none";
    switch (s.type) {
      case "geo": {
        const kind = str(p.geo, "rectangle");
        const attrs = { fill, stroke: color.solid, "stroke-width": stroke, "stroke-dasharray": dash };
        if (kind === "ellipse" || kind === "oval") g.append(el("ellipse", { ...attrs, cx: w / 2, cy: hgt / 2, rx: w / 2, ry: hgt / 2 }));
        else if (kind === "diamond") g.append(el("polygon", { ...attrs, points: `${w / 2},0 ${w},${hgt / 2} ${w / 2},${hgt} 0,${hgt / 2}` }));
        else if (kind === "triangle") g.append(el("polygon", { ...attrs, points: `${w / 2},0 ${w},${hgt} 0,${hgt}` }));
        else g.append(el("rect", { ...attrs, width: w, height: hgt, rx: kind === "rectangle" ? 4 : 12 }));
        if (str(p.text)) g.append(textBox(str(p.text), w, hgt, str(p.size, "m"), colorOf(p.labelColor ?? p.color).solid, str(p.align, "middle")));
        return g;
      }
      case "note":
        g.append(el("rect", { width: w, height: hgt, rx: 6, fill: color.light, stroke: color.solid, "stroke-width": 1 }));
        g.append(textBox(str(p.text), w, hgt, str(p.size, "m"), TEXT_COLOR, str(p.align, "middle")));
        return g;
      case "text":
        g.append(textBox(str(p.text), Math.max(w, 40), Math.max(hgt, (FONT[str(p.size, "m")] ?? FONT.m) * 1.6), str(p.size, "m"), color.solid, str(p.textAlign, "start")));
        return g;
      case "frame": {
        g.append(el("rect", { width: w, height: hgt, fill: "none", stroke: FRAME_COLOR, "stroke-width": 1 }));
        const label = el("text", { x: 0, y: -8, fill: FRAME_COLOR, "font-size": 16 });
        label.textContent = str(p.name);
        g.append(label);
        return g;
      }
      case "image": {
        const img = el("image", { width: w, height: hgt, preserveAspectRatio: "xMidYMid slice" });
        sourceOf(str(p.assetId)).then((url) => url && img.setAttribute("href", url));
        g.append(img);
        return g;
      }
      case "line": {
        const points = Object.values(p.points ?? {})
          .sort((a, b) => ((a.index ?? "") < (b.index ?? "") ? -1 : 1))
          .map((pt) => `${n(pt.x)},${n(pt.y)}`)
          .join(" ");
        g.append(el("polyline", { points, fill: "none", stroke: color.solid, "stroke-width": stroke, "stroke-dasharray": dash, "stroke-linecap": "round" }));
        return g;
      }
      case "draw":
      case "highlighter":
        for (const seg of p.segments ?? []) {
          const points = (seg.points ?? []).map((pt) => `${n(pt.x)},${n(pt.y)}`).join(" ");
          const marker = s.type === "highlighter";
          g.append(el("polyline", { points, fill: "none", stroke: color.solid, "stroke-width": marker ? stroke * 4 : stroke, "stroke-opacity": marker ? 0.35 : 1, "stroke-linecap": "round", "stroke-linejoin": "round" }));
        }
        return g;
      case "arrow": {
        const { start, end } = arrowEnds(s, board, placed);
        const line = el("g", {});
        line.append(el("line", { x1: start.x, y1: start.y, x2: end.x, y2: end.y, stroke: color.solid, "stroke-width": stroke, "stroke-dasharray": dash, "stroke-linecap": "round" }));
        // The arrowhead at the end (unless the board says none), as a small triangle along the line.
        if (p.arrowheadEnd !== "none") {
          const angle = Math.atan2(end.y - start.y, end.x - start.x);
          const size = stroke * 4;
          const left = { x: end.x - size * Math.cos(angle - 0.4), y: end.y - size * Math.sin(angle - 0.4) };
          const right = { x: end.x - size * Math.cos(angle + 0.4), y: end.y - size * Math.sin(angle + 0.4) };
          line.append(el("polygon", { points: `${end.x},${end.y} ${left.x},${left.y} ${right.x},${right.y}`, fill: color.solid }));
        }
        if (str(p.text)) {
          const label = el("g", { transform: `translate(${(start.x + end.x) / 2 - 100} ${(start.y + end.y) / 2 - 20})` });
          label.append(textBox(str(p.text), 200, 40, str(p.size, "m"), color.solid));
          line.append(label);
        }
        return line;
      }
      default:
        return null; // shapes the reader doesn't draw (embeds, videos, bookmarks…)
    }
  }

  function buildSvg() {
    const box = boardBounds(shapes);
    const svg = el("svg", { viewBox: `${box.x} ${box.y} ${box.w} ${box.h}`, xmlns: SVG });
    svg.append(el("rect", { x: box.x, y: box.y, width: box.w, height: box.h, class: "paper" }));
    const placed = new Map(shapes.map((s) => [s.id, s]));
    // Arrows on top, so they show over the shapes they connect.
    for (const s of [...shapes.filter((s) => s.type !== "arrow"), ...shapes.filter((s) => s.type === "arrow")]) {
      const node = drawShape(s, placed);
      if (node) svg.append(node);
    }
    return { svg, box };
  }

  function closeBoard() {
    resized?.disconnect();
    leaflet?.remove();
    resized = leaflet = null;
  }

  async function boardView(host) {
    const L = await loadLeaflet();
    if (!live || !host.isConnected) return;
    const { svg, box } = buildSvg();
    // One board unit is one map unit; the picture is laid over the drawing's room.
    const bounds = L.latLngBounds([-box.h, 0], [0, box.w]);
    const still = document.documentElement.dataset.motion === "reduce";
    const m = L.map(host, { crs: L.CRS.Simple, attributionControl: false, zoomControl: false, zoomSnap: 0.25, minZoom: -10, zoomAnimation: !still, fadeAnimation: !still, maxBounds: bounds.pad(0.25), maxBoundsViscosity: 1 });
    leaflet = m;
    L.control.zoom({ zoomInTitle: "Zoom in", zoomOutTitle: "Zoom out" }).addTo(m);
    // Koldron shows no hover tooltips: the zoom buttons keep only their accessible name.
    for (const a of host.querySelectorAll(".leaflet-control-zoom a")) a.removeAttribute("title");
    L.svgOverlay(svg, bounds, { interactive: false }).addTo(m);
    m.fitBounds(bounds);
    m.setMinZoom(m.getZoom() - 1);
    m.setMaxZoom(m.getZoom() + 5);
    resized = new ResizeObserver(() => m.invalidateSize());
    resized.observe(host);
  }

  function gallery() {
    const dialog = h("dialog", { className: "lightbox", ariaLabel: "Board image" });
    const big = h("img", { alt: "" });
    const close = h("button", { type: "button", className: "btn close", textContent: "Close" });
    close.onclick = () => dialog.close();
    dialog.onclick = (e) => e.target === dialog && dialog.close();
    dialog.append(big, close);
    const tiles = images.map((s, i) => {
      const li = h("li", {}, h("span", { className: "tile missing", ariaLabel: "Image not available", role: "img" }));
      sourceOf(String(s.props.assetId)).then((src) => {
        if (!src || !live) return;
        const tile = h("button", { type: "button", className: "tile", ariaLabel: `Open image ${i + 1}` }, h("img", { src, alt: "", loading: "lazy" }));
        tile.onclick = () => {
          big.src = src;
          dialog.showModal();
        };
        li.replaceChildren(tile);
      });
      return li;
    });
    return [h("ul", { className: "gallery" }, ...tiles), dialog];
  }

  function draw() {
    closeBoard();
    const focusedView = container.contains(document.activeElement) && document.activeElement.classList.contains("view");
    const views = h(
      "div",
      { className: "views", role: "group", ariaLabel: "Board view" },
      ...[["board", "Board"], ["images", `Images (${images.length})`]].map(([id, label]) => {
        const b = h("button", { type: "button", className: "view", textContent: label });
        b.setAttribute("aria-pressed", String(view === id));
        b.onclick = () => {
          view = id;
          onView(id);
          draw();
        };
        return b;
      }),
    );
    let body;
    if (view === "board") {
      if (!shapes.length) body = [h("p", { className: "muted", textContent: "This board is empty." })];
      else {
        const host = h("div", { className: "board-canvas", role: "img", ariaLabel: "Board" });
        body = [host];
        queueMicrotask(() => boardView(host)); // once the host is on the page, so Leaflet can measure it
      }
    } else body = images.length ? gallery() : [h("p", { className: "muted", textContent: "This board has no images." })];
    container.replaceChildren(h("div", { className: "board-tab" }, views, ...body));
    if (focusedView) container.querySelector('.view[aria-pressed="true"]')?.focus();
  }

  draw();
  return () => {
    live = false;
    closeBoard();
  };
}
