// A LegendKeeper timeline tab (port of DM Companion's TimelineView.svelte), in three views the DM switches between
// (remembered): a list in date order, the lanes side by side along a time axis, and a month calendar in the
// timeline's own calendar. Dates are shown as LegendKeeper writes them; the calendar's arithmetic (calendar.js) places
// the axis marks and the days.
import { workOut } from "./calendar.js";
import { mapLink, safeColor } from "./maps.js";
import { stackRows, yearStep } from "./timeline.js";

// LegendKeeper's own colour for an event that sets none.
const EVENT_DEFAULT = "#0079CC";
const LABEL_COLUMN = 160;
const PAD = 24;
const VIEWS = [["list", "List"], ["lanes", "Lanes"], ["calendar", "Calendar"]];

function h(tag, { dataset, style, ...props } = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  if (dataset) Object.assign(node.dataset, dataset);
  if (style) for (const [k, v] of Object.entries(style)) node.style.setProperty(k, v);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const plain = (a, b) => ((a ?? "") < (b ?? "") ? -1 : (a ?? "") > (b ?? "") ? 1 : 0);

/** Draws `timeline` (`{ lanes, events }`) into `container`. `calendar` is its calendar spec or null; `view` the view
 *  to start with; `onView` hears the DM switching views. Returns a function that removes it. */
export function renderTimeline(container, { timeline, calendar, view: startView, onView }) {
  let view = VIEWS.some(([id]) => id === startView) ? startView : "list";
  let zoom = 1;
  let month = null; // the month shown in the calendar view, once the DM steps away from the first event's
  let scroller = null;

  const worked = calendar ? workOut(calendar) : null;
  // Placeholders only shape LegendKeeper's own layout.
  const events = (timeline.events ?? [])
    .filter((e) => e.type !== "placeholder" && e.type !== "invisible-placeholder" && Number.isFinite(e.start))
    .sort((a, b) => a.start - b.start || plain(a.rank, b.rank));
  const lanes = [...(timeline.lanes ?? [])].sort((a, b) => plain(a.rank, b.rank));
  const laneOf = new Map(lanes.map((l) => [l.id, l]));

  const colorOf = (e) => safeColor(laneOf.get(e.laneId ?? "")?.style?.color ?? e.color, EVENT_DEFAULT);
  const when = (e) => (e.formattedEnd ? `${e.formattedStart ?? ""} – ${e.formattedEnd}` : (e.formattedStart ?? ""));
  const yearOf = (e) =>
    e.startDate ? [e.startDate.year, e.startDate.era?.abbr].filter((p) => p !== undefined && p !== "").join(" ") : worked ? worked.yearLabel(worked.dateOf(e.start).year) : "";
  /** The event's name: a link to the page it points at (handled by the reader), else text. */
  function nameOf(e, className) {
    const link = mapLink(e.uri);
    if (!link) return h("span", { className, textContent: e.name ?? "" });
    return h("a", { href: "#", className, textContent: e.name ?? "", dataset: link.doc ? { page: link.page, tab: link.doc } : { page: link.page } });
  }
  const hidden = (e) => (e.isHidden ? h("span", { className: "sr-only", textContent: " (Hidden)" }) : null);

  function views() {
    return h(
      "div",
      { className: "views", role: "group", ariaLabel: "Timeline view" },
      ...VIEWS.map(([id, label]) => {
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
  }

  function list() {
    const groups = [];
    for (const e of events) {
      const label = yearOf(e);
      if (groups.at(-1)?.label === label) groups.at(-1).events.push(e);
      else groups.push({ label, events: [e] });
    }
    return h(
      "ol",
      { className: "years" },
      ...groups.map((g) =>
        h(
          "li",
          {},
          h("h2", { className: "year", textContent: g.label }),
          h(
            "ul",
            { className: "events" },
            ...g.events.map((e) => {
              const lane = laneOf.get(e.laneId ?? "");
              return h(
                "li",
                { className: `event${e.isHidden ? " hatched" : ""}${e.type === "note" ? " note" : ""}` },
                h("span", { className: "dot", ariaHidden: "true", style: { background: colorOf(e) } }),
                h("span", { className: "when", textContent: when(e) }),
                h("span", {}, nameOf(e, "name"), hidden(e)),
                lane ? h("span", { className: "lane-tag", textContent: lane.name }) : null,
              );
            }),
          ),
        ),
      ),
    );
  }

  function lanesView() {
    const width = container.clientWidth;
    const from = events[0]?.start ?? 0;
    const to = Math.max(from + 1, ...events.map((e) => e.end ?? e.start));
    // Pixels per minute: zoom 1 fits the whole timeline in the width.
    const scale = (Math.max(200, width - LABEL_COLUMN - 2 * PAD) * zoom) / (to - from);
    const xOf = (minute) => PAD + (minute - from) * scale;
    const trackWidth = 2 * PAD + (to - from) * scale;

    // Each lane's events, stacked into rows where they'd overlap (a label takes room even for a moment).
    const groups = [...lanes, null]
      .map((lane) => {
        const own = events.filter((e) => (lane ? e.laneId === lane.id : !e.laneId || !laneOf.has(e.laneId)));
        const items = own.map((e) => {
          const left = xOf(e.start);
          const bar = e.end ? Math.max(6, (e.end - e.start) * scale) : 0;
          return { e, left, right: left + Math.max(bar, (e.name?.length ?? 0) * 7 + 28), bar };
        });
        const { rows, count } = stackRows(items);
        return { lane, items: items.map((it, i) => ({ ...it, row: rows[i] })), count };
      })
      .filter((g) => g.lane || g.items.length);

    // Year marks along the axis, spaced so their labels fit.
    const marks = [];
    if (worked) {
      const first = worked.dateOf(from).year;
      const last = worked.dateOf(to).year;
      const step = yearStep(worked.yearDays(first) * worked.perDay * scale, 90);
      for (let y = first; y <= last + 1 && marks.length < 400; y += step) {
        if (y === 0 && !calendar?.hasZeroYear) continue;
        marks.push({ x: xOf(worked.startDay(y) * worked.perDay), label: worked.yearLabel(y) });
      }
    }
    const px = (n) => `${n}px`;
    const gridlines = () => marks.map((m) => h("span", { className: "gridline", style: { left: px(m.x) } }));

    const zoomOut = h("button", { type: "button", className: "btn", textContent: "−", ariaLabel: "Zoom out", disabled: zoom <= 1 });
    const zoomIn = h("button", { type: "button", className: "btn", textContent: "+", ariaLabel: "Zoom in" });
    const fit = h("button", { type: "button", className: "btn", textContent: "Fit", disabled: zoom === 1 });
    zoomOut.onclick = () => zoomBy(0.8);
    zoomIn.onclick = () => zoomBy(1.25);
    fit.onclick = () => ((zoom = 1), draw());

    const board = h(
      "div",
      { className: "board", style: { width: px(LABEL_COLUMN + trackWidth), "--label": px(LABEL_COLUMN) } },
      h(
        "div",
        { className: "axis-row" },
        h("span", { className: "lane-name" }),
        h("div", { className: "axis", style: { width: px(trackWidth) } }, ...marks.map((m) => h("span", { className: "mark", textContent: m.label, style: { left: px(m.x) } }))),
      ),
      ...groups.map((g) => {
        const rowHeight = g.lane?.size === "lg" ? 40 : 30;
        return h(
          "div",
          { className: "lane" },
          h("span", { className: "lane-name", textContent: g.lane?.name ?? "Other" }),
          h(
            "div",
            { className: "track", style: { width: px(trackWidth), height: px(g.count * rowHeight + 8) } },
            ...gridlines(),
            ...g.items.map((it) => {
              const item = h(
                "span",
                { className: `item${it.e.isHidden ? " hatched" : ""}`, style: { left: px(it.left), top: px(4 + it.row * rowHeight), "--event": colorOf(it.e) } },
                it.bar ? h("span", { className: "span-bar", style: { width: px(it.bar) } }) : h("span", { className: "dot" }),
                nameOf(it.e, "label"),
                h("span", { className: "sr-only", textContent: `, ${when(it.e)}` }),
                hidden(it.e),
              );
              return item;
            }),
          ),
        );
      }),
    );
    scroller = h("div", { className: "scroller" }, board);
    scroller.onwheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - scroller.getBoundingClientRect().left);
    };
    return [h("div", { className: "zoom" }, zoomOut, zoomIn, fit, h("span", { className: "muted hint", textContent: "Ctrl + scroll wheel zooms; drag the scrollbar or Shift + scroll wheel to move." })), scroller];
  }

  function zoomBy(factor, atX) {
    const before = zoom;
    const at = atX ?? (scroller?.clientWidth ?? 0) / 2;
    const anchor = at + (scroller?.scrollLeft ?? 0);
    zoom = Math.min(10_000, Math.max(1, zoom * factor));
    draw();
    // Keep the point under the pointer (or the middle) where it was.
    if (scroller) scroller.scrollLeft = anchor * (zoom / before) - at;
  }

  function calendarView() {
    if (!worked) return [h("p", { className: "muted", textContent: "This timeline's calendar isn't downloaded yet. Refresh all to download it." })];
    const onCalendar = events.filter((e) => e.showOnCalendar !== false);
    if (!month) {
      const first = onCalendar[0] ?? events[0];
      const d = worked.dateOf(first ? first.start : 0);
      month = { year: d.year, month: d.month };
    }
    const m = worked.monthsOf(month.year)[month.month];
    if (!m) return [h("p", { className: "muted", textContent: "This timeline's calendar isn't downloaded yet. Refresh all to download it." })];
    const start = worked.weekdayOf({ year: month.year, month: month.month, day: 1 });
    const byDay = new Map();
    for (const e of onCalendar) {
      const d = worked.dateOf(e.start);
      if (d.year === month.year && d.month === month.month) byDay.set(d.day, [...(byDay.get(d.day) ?? []), e]);
    }
    // Whether the reader's arithmetic agrees with the dates LegendKeeper sends: if not, this calendar uses a rule the
    // reader doesn't follow yet, and the axis and calendar may be off; the list (LegendKeeper's own dates) is right.
    const disagrees = events.some((e) => {
      if (!e.startDate) return false;
      const d = worked.dateOf(e.start);
      return d.month + 1 !== e.startDate.month || d.day !== e.startDate.day || worked.eraYear(d.year).year !== e.startDate.year;
    });
    const stepper = (text, label, go) => {
      const b = h("button", { type: "button", className: "btn", textContent: text, ariaLabel: label });
      b.onclick = () => {
        go();
        draw();
      };
      return b;
    };
    const stepMonth = (by) => {
      let { year, month: i } = month;
      i += by;
      if (i < 0) {
        year = worked.prev(year);
        i = worked.monthsOf(year).length - 1;
      } else if (i >= worked.monthsOf(year).length) {
        year = worked.next(year);
        i = 0;
      }
      month = { year, month: Math.max(0, i) };
    };
    const stepYear = (by) => {
      const year = by < 0 ? worked.prev(month.year) : worked.next(month.year);
      month = { year, month: Math.min(month.month, worked.monthsOf(year).length - 1) };
    };
    return [
      disagrees ? h("p", { className: "muted note-line", textContent: "Some days may be off: this calendar uses a rule the reader doesn't follow yet. The list shows LegendKeeper's own dates." }) : null,
      h(
        "div",
        { className: "month-bar" },
        stepper("«", "Previous year", () => stepYear(-1)),
        stepper("‹", "Previous month", () => stepMonth(-1)),
        h("h2", { className: "month-name", ariaLive: "polite", textContent: `${m.name} ${worked.yearLabel(month.year)}` }),
        stepper("›", "Next month", () => stepMonth(1)),
        stepper("»", "Next year", () => stepYear(1)),
      ),
      h(
        "div",
        { className: "month", style: { "--days": String(Math.max(1, calendar.weekdays.length)) } },
        ...calendar.weekdays.map((wd) => h("span", { className: "weekday", textContent: wd.name })),
        ...Array.from({ length: start }, () => h("span", { className: "day empty", ariaHidden: "true" })),
        ...Array.from({ length: m.days }, (_, i) =>
          h(
            "div",
            { className: "day" },
            h("span", { className: "day-number", textContent: String(i + 1) }),
            ...(byDay.get(i + 1) ?? []).map((e) => h("span", { className: `chip${e.isHidden ? " hatched" : ""}`, style: { "--event": colorOf(e) } }, nameOf(e, ""), hidden(e))),
          ),
        ),
      ),
    ];
  }

  /** Draws the view again; a button that had the focus has it again afterwards (found by its name). */
  function draw() {
    const focused = container.contains(document.activeElement) && document.activeElement.tagName === "BUTTON" ? document.activeElement : null;
    const name = focused && (focused.getAttribute("aria-label") ?? focused.textContent);
    const body = !events.length ? [h("p", { className: "muted", textContent: "This timeline has no events yet." })] : view === "lanes" ? lanesView() : view === "calendar" ? calendarView() : [list()];
    container.replaceChildren(h("div", { className: "timeline" }, views(), ...body.filter(Boolean)));
    if (name) [...container.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name && !b.disabled)?.focus();
  }

  draw();
  // The lanes fit the width at zoom 1: drawn again when it changes.
  let lastWidth = container.clientWidth;
  const resized = new ResizeObserver(() => {
    if (view !== "lanes" || container.clientWidth === lastWidth) return;
    lastWidth = container.clientWidth;
    draw();
  });
  resized.observe(container);
  return () => resized.disconnect();
}
