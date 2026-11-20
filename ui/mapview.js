// A LegendKeeper map tab (port of DM Companion's MapView.svelte): its image with the pins, labels, regions and paths
// drawn on it, in Leaflet (vendor/leaflet, loaded the first time a map is shown). Names, fills and lines show as
// LegendKeeper sets them (always, on hover, or never). Nothing on the map is clickable; it only answers hovering. The
// arrow in the bottom-right corner slides open a panel with every place that links to a page, so each link is
// reachable by keyboard too. Hidden places are marked.
//
// Online the map loads in tiles (only the pieces in view), fetched through Koldron as the page's policy blocks remote
// images; meanwhile the whole image is downloaded and kept for offline use. Offline, or when tiles fail, the kept
// image is shown.
import { imageUrl, keepImage } from "./images.js";
import { dashArray, iconChar, labelSize, mapLink, nativeZoom, safeColor, shownAs, textElement, tileTemplate, visibility, visibleAt } from "./maps.js";

// LegendKeeper's own defaults for a feature without a colour.
const PIN_DEFAULT = "#A7A7A7";
const SHAPE_DEFAULT = "#3B82F6";

const once = (load) => {
  let p = null;
  return () => (p ??= load());
};
const readJson = (path) => fetch(path).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
export const loadLeaflet = once(
  () =>
    new Promise((done, failed) => {
      document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "vendor/leaflet/leaflet.css" }));
      const script = Object.assign(document.createElement("script"), { src: "vendor/leaflet/leaflet.js" });
      script.onload = () => done(window.L);
      script.onerror = () => failed(new Error("The map library couldn't be loaded."));
      document.head.append(script);
    }),
);
const loadIcons = once(() => Promise.all([readJson("vendor/tabler/codes.json"), readJson("icon-mapping.json")]));

function h(tag, { dataset, ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** Draws `map` (a page's map tab as downloaded) into `container`. `call` is koldron.js's; `view` is the saved
 *  `{ lat, lng, zoom }` or null; `onView` hears where the map was moved to. Returns a function that removes it. */
export function renderMap(container, { call, campaign, map, view, onView }) {
  let live = true;
  let leaflet = null;
  let resized = null;
  const status = (text, className = "muted") => container.replaceChildren(h("p", { className, role: className === "error" ? "alert" : "status", textContent: text }));

  // The places that link to a page, in LegendKeeper's order, for the links panel.
  const linked = map.features.flatMap((f) => {
    const name = shownAs(f).name?.trim();
    const link = mapLink(f.uri);
    return f.type !== "folder" && name && link ? [{ f, name, link }] : [];
  });

  /** A place's name on the map, as text: the app's own look, at the size LegendKeeper gives it. */
  function nameOf(f) {
    const el = textElement(shownAs(f).name ?? "");
    el.className = `lk-name lk-size-${labelSize(f.labelSize)}`;
    if (f.isHidden) el.append(Object.assign(textElement(" (Hidden)"), { className: "sr-only" }));
    return el;
  }

  // Everything that comes and goes (a name or fill on hover, a feature at its zoom levels) stays on the map and eases
  // in and out through a class the CSS animates.
  const elementOf = (layer) => layer.getElement?.();
  const tooltipOf = (layer) => layer.getTooltip()?.getElement();

  function nameLabel(layer, f, direction) {
    const shown = visibility(f.labelVisibility, "hover");
    if (!shownAs(f).name || shown === "never") return;
    const hover = shown === "hover";
    layer.bindTooltip(nameOf(f), { permanent: true, direction, className: `lk-name-tip${hover ? " lk-hover-off" : ""}`, opacity: 1 });
    if (hover) {
      layer.on("mouseover", () => tooltipOf(layer)?.classList.remove("lk-hover-off"));
      layer.on("mouseout", () => tooltipOf(layer)?.classList.add("lk-hover-off"));
    }
  }

  /** A fill or line shown only while the pointer is on the feature (CSS wins over Leaflet's opacity). */
  function onHover(layer, kind, opacity) {
    layer.on("add", () => {
      const el = elementOf(layer);
      el?.style.setProperty("--lk-opacity", String(opacity));
      el?.classList.add(`lk-${kind}-hover`);
    });
    layer.on("mouseover", () => elementOf(layer)?.classList.add("lk-on"));
    layer.on("mouseout", () => elementOf(layer)?.classList.remove("lk-on"));
  }

  function draw(L, m, codes, mapping) {
    const ranged = [];
    const showRanged = () => {
      for (const { layer, range } of ranged) {
        const out = !visibleAt(range, m.getZoom(), m.getMinZoom(), m.getMaxZoom());
        elementOf(layer)?.classList.toggle("lk-zoom-out", out);
        tooltipOf(layer)?.classList.toggle("lk-zoom-out", out);
      }
    };
    m.on("zoomend", showRanged);
    for (const f of map.features) {
      let layer = null;
      if (f.type === "pin" && f.pos) {
        // Icon, colour and shape as LegendKeeper shows them: the linked page's when the pin is synced to it.
        const look = shownAs(f);
        const color = safeColor(look.iconColor, PIN_DEFAULT);
        // The icon is one character of Tabler's font, from its own table, so nothing from the world reaches the markup.
        const glyph = iconChar(look.iconGlyph, codes, mapping);
        const bare = look.iconShape === "none";
        const size = f.iconSize === "small" ? 26 : 36;
        const i = glyph ? `<i class="lk-glyph">${glyph}</i>` : "";
        const icon = L.divIcon({
          className: `lk-pin${bare ? " lk-bare" : ""}${bare && !glyph ? " lk-dot" : ""}${f.isHidden ? " lk-hidden" : ""}`,
          html: bare ? `<span class="glyph" style="color:${color};--pin:${size}px">${i}</span>` : `<span class="shape" style="background:${color};--pin:${size}px">${i}</span>`,
          iconSize: [size, size],
          iconAnchor: bare ? [size / 2, size / 2] : [size / 2, size],
          tooltipAnchor: [0, bare ? -size / 2 : -size],
        });
        layer = L.marker(f.pos, { icon, keyboard: false, bubblingMouseEvents: false });
        nameLabel(layer, f, "top");
      } else if (f.type === "label" && f.pos) {
        // A label is just its name, always shown.
        layer = L.marker(f.pos, { icon: L.divIcon({ className: "lk-label", html: "", iconSize: undefined }), keyboard: false, interactive: false });
        layer.on("add", (e) => e.target.getElement()?.replaceChildren(nameOf(f)));
      } else if (f.type === "region" && (f.polygons?.length || f.polygon?.length)) {
        const width = f.strokeWidth ?? 2;
        const fill = f.fillStyle === "none" ? 0 : (f.fillOpacity ?? 0.2);
        const fillShown = visibility(f.fillVisibility, "always");
        layer = L.polygon(f.polygons ?? [f.polygon], {
          color: safeColor(f.color, SHAPE_DEFAULT),
          weight: f.borderStyle === "none" ? 0 : width,
          opacity: f.strokeOpacity ?? 1,
          fillOpacity: fillShown === "always" ? fill : 0,
          dashArray: f.isHidden ? dashArray("dashed", width) : dashArray(f.borderStyle, width),
          className: f.isHidden ? "lk-hidden-shape" : undefined,
        });
        if (fillShown === "hover") onHover(layer, "fill", fill);
        nameLabel(layer, f, "center");
      } else if (f.type === "path" && f.polyline?.length) {
        const width = f.strokeWidth ?? 3;
        // An unseen line still answers the pointer, for its name.
        const opacity = f.strokeOpacity ?? 1;
        const lineShown = visibility(f.strokeVisibility, "always");
        layer = L.polyline(f.polyline, {
          color: safeColor(f.color, SHAPE_DEFAULT),
          weight: width,
          opacity: lineShown === "always" ? opacity : 0,
          dashArray: f.isHidden ? dashArray("dashed", width) : dashArray(f.strokeStyle, width),
          className: f.isHidden ? "lk-hidden-shape" : undefined,
        });
        if (lineShown === "hover") onHover(layer, "line", opacity);
        nameLabel(layer, f, "center");
      }
      if (!layer) continue;
      layer.addTo(m);
      if (f.visibilityRange) ranged.push({ layer, range: f.visibilityRange });
    }
    showRanged();
  }

  /** A tile layer whose pieces come through net.fetch, as blob: URLs released when the piece leaves the map. */
  function fetchedTiles(L, template, options) {
    const Layer = L.TileLayer.extend({
      createTile(coords, done) {
        const img = document.createElement("img");
        img.alt = "";
        call("net.fetch", this.getTileUrl(coords)).then(
          (bytes) => {
            img.onload = () => done(null, img);
            img.onerror = () => done(new Error("tile"), img);
            img.src = URL.createObjectURL(new Blob([bytes]));
          },
          (e) => done(e, img),
        );
        return img;
      },
    });
    const layer = new Layer(template, options);
    layer.on("tileunload", (e) => e.tile.src.startsWith("blob:") && URL.revokeObjectURL(e.tile.src));
    return layer;
  }

  function linksPanel() {
    const panel = h("aside", { className: "map-links", ariaLabel: "Links on this map", inert: true }, h("h2", { className: "map-links-title", textContent: "Links on this map" }));
    panel.append(
      h(
        "ul",
        { className: "page-links" },
        ...linked.map(({ f, name, link }) => {
          const a = h("a", { href: "#", dataset: link.doc ? { page: link.page, tab: link.doc } : { page: link.page } }, name);
          if (f.isHidden) a.append(h("span", { className: "sr-only", textContent: " (Hidden)" }));
          return h("li", { className: f.isHidden ? "hatched" : "" }, a);
        }),
      ),
    );
    const open = `Show the links on this map (${new Intl.NumberFormat().format(linked.length)})`;
    const toggle = h("button", { type: "button", className: "map-links-toggle", ariaLabel: open, ariaExpanded: "false", textContent: "‹" });
    toggle.onclick = () => {
      const opening = panel.inert;
      panel.inert = !opening;
      panel.classList.toggle("open", opening);
      toggle.classList.toggle("open", opening);
      toggle.ariaExpanded = String(opening);
      toggle.ariaLabel = opening ? "Hide the links on this map" : open;
    };
    return [panel, toggle];
  }

  (async () => {
    const image = map.image;
    if (!image) return status("This map has no image yet.");
    const tiles = navigator.onLine ? tileTemplate(image.tiles?.urlTemplate) : null;
    if (!image.url && !tiles) return status("This older tiled map only shows while online. Open it in LegendKeeper.");
    status("Loading the map…");
    try {
      const [L, [codes, mapping]] = await Promise.all([loadLeaflet(), loadIcons()]);
      if (!live) return;
      const el = h("div", { className: "map", role: "region", ariaLabel: "Map" });
      container.replaceChildren(h("div", { className: "map-frame" }, el, ...(linked.length ? linksPanel() : [])));
      const bounds = L.latLngBounds(image.bounds);
      const still = document.documentElement.dataset.motion === "reduce";
      const m = L.map(el, {
        crs: L.CRS.Simple,
        attributionControl: false,
        zoomControl: false,
        zoomSnap: 0.25,
        zoomAnimation: !still,
        fadeAnimation: !still,
        markerZoomAnimation: !still,
        // The map can't be dragged past the image's edges; zoomed out further than the area, the image stays centred.
        maxBounds: bounds,
        maxBoundsViscosity: 1,
      });
      leaflet = m;
      L.control.zoom({ zoomInTitle: "Zoom in", zoomOutTitle: "Zoom out" }).addTo(m);
      // Leaflet's zoom buttons get a title; Koldron shows no hover tooltips, so they keep only their accessible name.
      for (const a of el.querySelectorAll(".leaflet-control-zoom a")) a.removeAttribute("title");
      const showImage = async () => {
        const src = await imageUrl(call, campaign, image.url);
        if (!live) return;
        if (!src) throw new Error("This map's image isn't on LegendKeeper's own host.");
        L.imageOverlay(src, bounds, { alt: "" }).addTo(m).bringToBack();
      };
      if (tiles) {
        const layer = fetchedTiles(L, tiles, { bounds, noWrap: true, minNativeZoom: 0, maxNativeZoom: image.tiles.maxNativeZoom });
        // Tiles that can't be loaded at all (none came in): the kept image instead.
        let loaded = false;
        layer.on("tileload", () => (loaded = true));
        layer.once("tileerror", () => {
          if (loaded || !image.url) return;
          m.removeLayer(layer);
          showImage().catch((e) => live && status(`Couldn't show the map. ${e.message}`, "error"));
        });
        layer.addTo(m);
        // Kept for offline use; nothing waits for it. shortcut: a map image over 50 MB can't be kept (storage.putFile's
        // limit), so it shows online only; split it in LegendKeeper or ask Koldron for a bigger limit if that's common.
        if (image.url) keepImage(call, campaign, image.url).catch(() => {});
      } else {
        await showImage();
        if (!live) return;
      }
      // Zoomed out at most to half the size at which the whole image fits; the area follows the window.
      const fill = () => m.setMinZoom(m.getBoundsZoom(bounds) - 1);
      fill();
      m.setMaxZoom(nativeZoom(image.width, image.height) + 2);
      if (view && [view.lat, view.lng, view.zoom].every(Number.isFinite)) m.setView([view.lat, view.lng], view.zoom);
      else m.setView(bounds.getCenter(), m.getBoundsZoom(bounds, true)); // opens filling the area, as before
      m.on("moveend", () => {
        const c = m.getCenter();
        onView({ lat: c.lat, lng: c.lng, zoom: m.getZoom() });
      });
      draw(L, m, codes, mapping);
      resized = new ResizeObserver(() => {
        m.invalidateSize();
        fill();
      });
      resized.observe(el);
    } catch (e) {
      if (live) status(`Couldn't show the map. ${e.message}`, "error");
    }
  })();

  return () => {
    live = false;
    resized?.disconnect();
    leaflet?.remove();
  };
}
