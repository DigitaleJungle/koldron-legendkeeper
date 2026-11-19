// Helpers for drawing a LegendKeeper map (port of DM Companion's maps.ts and icons.ts): what a feature links to, its
// look, when it shows, and its pin icon.

/** The page (and tab) a feature's `uri` points at: `lk://resources/<id>` or `lk://resources/<id>/docs/<doc>`. A link
 *  to a document alone (`lk://documents/<doc>`) names no page, so it's left out. */
export function mapLink(uri) {
  const m = uri?.match(/^lk:\/\/resources\/([A-Za-z0-9_-]+)(?:\/docs\/([A-Za-z0-9_-]+))?\/?$/);
  return m ? { page: m[1], doc: m[2] } : null;
}

/** A border or line style as an SVG dash pattern, scaled to the line's width; undefined for a solid line. */
export function dashArray(style, width) {
  if (style === "dashed") return `${width * 3} ${width * 2}`;
  if (style === "dotted") return `${width} ${width * 2}`;
  return undefined;
}

/** A colour from the world, only when it's a plain `#hex` (it goes into the map's markup), else `fallback`. */
export const safeColor = (color, fallback) => (color && /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : fallback);

/** A map's tile address template, only when it's https on LegendKeeper's tile host (the addon fetches its pieces
 *  from there, `net:tiles.legendkeeper.com`); null otherwise. */
export function tileTemplate(template) {
  if (!template) return null;
  try {
    const url = new URL(template.replace(/\{[xyz]\}/g, "0"));
    return url.protocol === "https:" && url.hostname === "tiles.legendkeeper.com" && template.includes("{z}") ? template : null;
  } catch {
    return null;
  }
}

/** A name from the world as an element holding it as text. Leaflet puts a plain string into a tooltip as HTML, so a
 *  name like `<img onerror=…>` would run; an element it shows as it is. */
export function textElement(text, doc = document) {
  const span = doc.createElement("span");
  span.textContent = text;
  return span;
}

/** A feature's name and look as LegendKeeper shows it. Synced to the page it links to, that page's values win (its
 *  own fill in what the page lacks); not synced, its own win (the page's fill in what it lacks). */
export function shownAs(f) {
  const page = f.inherited ?? {};
  const pick = (key) => (f.isSynced ? page[key] || f[key] : f[key] || page[key]) || undefined;
  return { name: pick("name"), iconGlyph: pick("iconGlyph"), iconColor: pick("iconColor"), iconShape: pick("iconShape") };
}

/** A feature's name, fill or line visibility as LegendKeeper sets it ("always", "hover" or "never"); without a
 *  setting it shows as LegendKeeper does by default (`fallback`). */
export const visibility = (value, fallback) => (value === "always" || value === "hover" || value === "never" ? value : fallback);

/** The size a name is drawn at, from LegendKeeper's `labelSize` (xs to 3xl; older maps say small, medium or large). */
export function labelSize(size) {
  const sizes = { xs: "xs", sm: "sm", small: "sm", md: "md", medium: "md", lg: "lg", large: "lg", xl: "xl", "2xl": "2xl", "3xl": "2xl" };
  return Object.hasOwn(sizes, size ?? "") ? sizes[size] : "md";
}

/** Whether a feature shows at this zoom. LegendKeeper's `visibilityRange` is `[from, to]` as a share of the map's zoom
 *  range, 0 fully zoomed out to 1 fully zoomed in; without one it always shows. */
export function visibleAt(range, zoom, min, max) {
  if (!range || max <= min) return true;
  const at = (zoom - min) / (max - min);
  const slack = 1e-6; // the edges count as inside
  return at >= range[0] - slack && at <= range[1] + slack;
}

/** The zoom at which the map image shows at its own size: LegendKeeper's frame is the image's pixels / 2^z. */
export const nativeZoom = (width, height) => Math.max(0, Math.ceil(Math.log2(Math.max(width, height) / 256)));

// ---- Pin icons. LegendKeeper names its icons after Font Awesome ("fas fa-flag", "castle"); the reader draws them with
// Tabler's outline icon font (vendor/tabler). Which icon each name gets is in icon-mapping.json (LegendKeeper name →
// Tabler name; keys starting with _ are notes); a name not in it uses the Tabler icon of the same name, if any.

/** The Tabler name for a LegendKeeper icon name, then through the mapping; null for anything that isn't a plain name. */
export function iconName(name, mapping) {
  if (!name) return null;
  const bare = name.trim().replace(/^(?:fa[srbl]?|fa-(?:solid|regular|light|brands))\s+fa-/, "").replace(/^fa-/, "");
  if (!/^[a-z0-9-]+$/.test(bare)) return null;
  const mapped = Object.hasOwn(mapping, bare) ? mapping[bare] : undefined;
  return typeof mapped === "string" && mapped ? mapped : bare;
}

/** The character that draws a LegendKeeper icon in Tabler's font; null when Tabler has nothing for it. */
export function iconChar(name, codes, mapping) {
  const icon = iconName(name, mapping);
  // Only the table's own entries: on a plain object, "constructor" would find JavaScript's built-in function.
  const code = icon && Object.hasOwn(codes, icon) ? codes[icon] : undefined;
  return typeof code === "number" ? String.fromCodePoint(code) : null;
}
