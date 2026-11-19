// A LegendKeeper calendar worked out: which months and leap days each year has, where each year starts, what weekday a
// day is, and which era a year belongs to. Follows the rules in LegendKeeper's API reference (CalendarSpec): minute 0
// is the start of the first year (year 0 with a zero year, else year 1); a month occurs every `interval` years shifted
// by `offset`; a leap day adds one day to the end of its month in the years its `interval` terms select ("400,!100,4");
// weekdays run on from `epochWeekday`, or restart every month.

// A month as it falls in a year is `{ index, name, days, intercalary }` (its place in the calendar's list, its name, its
// days with leap days added); a date is `{ year, month, day }` (year counted from the epoch, as in `startDay`, the
// month's position in that year, the day of the month). The calendar spec is LegendKeeper's, as downloaded.

const mod = (a, n) => ((a % n) + n) % n;

/** A leap day's `interval`, e.g. "400,!100,4" or "4+1", as terms: every `every` years, shifted by `plus`, or not. */
export function leapTerms(interval) {
  return interval
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const not = t.startsWith("!");
      const [every, plus] = t.replace(/^!/, "").split("+").map(Number);
      return { every, plus: plus || 0, not };
    })
    .filter((t) => Number.isInteger(t.every) && t.every > 0)
    .sort((a, b) => b.every - a.every);
}

/** Whether the terms select this year: the term with the largest interval that fits decides ("400,!100,4"). */
export function leapIn(year, terms, offset = 0) {
  for (const t of terms) if (mod(year - t.plus - offset, t.every) === 0) return !t.not;
  return false;
}

export function workOut(cal) {
  const perDay = cal.hoursInDay * cal.minutesInHour;
  const zero = !!cal.hasZeroYear;
  const first = zero ? 0 : 1;
  const weekdays = Math.max(1, cal.weekdays.length);
  const leaps = (cal.leapDays ?? []).map((l) => ({ month: l.month, terms: leapTerms(l.interval), offset: l.offset ?? 0 }));

  const next = (y) => (y + 1 === 0 && !zero ? 1 : y + 1);
  const prev = (y) => (y - 1 === 0 && !zero ? -1 : y - 1);

  const monthsCache = new Map();
  /** The months a year has, in order, with their days that year. */
  function monthsOf(year) {
    let months = monthsCache.get(year);
    if (!months) {
      months = cal.months.flatMap((m, index) => {
        const every = m.interval ?? 1;
        if (every > 1 && mod(year - (m.offset ?? 0), every) !== 0) return [];
        const extra = leaps.filter((l) => l.month === index && leapIn(year, l.terms, l.offset)).length;
        return [{ index, name: m.name, days: m.length + extra, intercalary: !!m.isIntercalary }];
      });
      monthsCache.set(year, months);
    }
    return months;
  }
  const yearDays = (year) => monthsOf(year).reduce((n, m) => n + m.days, 0);

  // The first day of each year, counted in days from the epoch; filled in year by year, outwards from the epoch.
  const starts = new Map([[first, 0]]);
  let highest = first;
  let lowest = first;
  /** The day (from the epoch, negative before it) a year starts on. */
  function startDay(year) {
    while (year > highest) {
      starts.set(next(highest), starts.get(highest) + yearDays(highest));
      highest = next(highest);
    }
    while (year < lowest) {
      const before = prev(lowest);
      starts.set(before, starts.get(lowest) - yearDays(before));
      lowest = before;
    }
    return starts.get(year) ?? starts.get(next(year)); // a year 0 that doesn't exist: the year after
  }

  /** The date a minute falls on. */
  function dateOf(minute) {
    const day = Math.floor(minute / perDay);
    let year = first;
    while (startDay(next(year)) <= day) year = next(year);
    while (startDay(year) > day) year = prev(year);
    let left = day - startDay(year);
    const months = monthsOf(year);
    for (let i = 0; i < months.length; i++) {
      if (left < months[i].days) return { year, month: i, day: left + 1 };
      left -= months[i].days;
    }
    return { year, month: months.length - 1, day: months.at(-1)?.days ?? 1 }; // not reached for a valid calendar
  }

  /** The day (from the epoch) a date is on. */
  function dayOf(d) {
    return startDay(d.year) + monthsOf(d.year).slice(0, d.month).reduce((n, m) => n + m.days, 0) + d.day - 1;
  }

  /** The weekday (index into `weekdays`) of a date. */
  const weekdayOf = (d) => (cal.weekResetsEachMonth ? mod(d.day - 1, weekdays) : mod((cal.epochWeekday ?? 0) + dayOf(d), weekdays));

  /** A year as LegendKeeper shows it: the era it falls in, and the year counted in that era. */
  function eraYear(year) {
    const startMinute = startDay(year) * perDay;
    const neg = cal.negativeEra;
    if (startMinute < 0 && neg) return { year: zero ? -year : -year, abbr: neg.hideAbbr ? "" : (neg.abbr ?? ""), name: neg.name };
    const eras = [...(cal.positiveEras ?? [])].sort((a, b) => a.startsAt - b.startsAt);
    const era = eras.filter((e) => e.startsAt <= Math.max(0, startMinute)).at(-1) ?? eras[0];
    if (!era) return { year, abbr: "", name: "" };
    const shown = !era.resetMode || era.resetMode === "none" ? year : year - dateOf(era.startsAt).year + first;
    return { year: shown, abbr: era.hideAbbr ? "" : (era.abbr ?? ""), name: era.name };
  }
  const yearLabel = (year) => {
    const e = eraYear(year);
    return e.abbr ? `${e.year} ${e.abbr}` : String(e.year);
  };

  return { perDay, first, next, prev, monthsOf, yearDays, startDay, dateOf, dayOf, weekdayOf, eraYear, yearLabel };
}

