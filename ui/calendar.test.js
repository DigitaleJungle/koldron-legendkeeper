import { describe, expect, it } from "vitest";
import { leapIn, leapTerms, workOut } from "./calendar.js";

// The Gregorian calendar as a LegendKeeper spec: no year 0, the 400/100/4 leap rule on February, and 1 January of
// year 1 a Monday (proleptic Gregorian), so real dates can check the arithmetic.
const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const gregorian = {
  id: "gregorian",
  name: "Gregorian",
  hasZeroYear: false,
  months: names.map((name, i) => ({ id: name, name, length: lengths[i] })),
  leapDays: [{ month: 1, interval: "400,!100,4" }],
  weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((name) => ({ id: name, name })),
  epochWeekday: 1,
  hoursInDay: 24,
  minutesInHour: 60,
  negativeEra: { name: "Before Christ", abbr: "BC" },
  positiveEras: [{ name: "Anno Domini", abbr: "AD", startsAt: 0, resetMode: "none" }],
};
const g = workOut(gregorian);

describe("LegendKeeper calendars", () => {
  it("reads leap rules, the largest fitting interval deciding", () => {
    const rule = leapTerms("400,!100,4");
    expect([2000, 2024, 1600].map((y) => leapIn(y, rule))).toEqual([true, true, true]);
    expect([1900, 2023, 2100].map((y) => leapIn(y, rule))).toEqual([false, false, false]);
    expect(leapIn(5, leapTerms("4+1"))).toBe(true);
  });

  it("gives each year its days", () => {
    expect(g.yearDays(2000)).toBe(366);
    expect(g.yearDays(1900)).toBe(365);
    expect(g.yearDays(2024)).toBe(366);
    expect(g.monthsOf(2024)[1]).toEqual({ index: 1, name: "February", days: 29, intercalary: false });
  });

  it("knows the weekday of real dates", () => {
    // 29 October 2026 is a Thursday, 1 January 2000 a Saturday.
    expect(gregorian.weekdays[g.weekdayOf({ year: 2026, month: 9, day: 29 })].name).toBe("Thursday");
    expect(gregorian.weekdays[g.weekdayOf({ year: 2000, month: 0, day: 1 })].name).toBe("Saturday");
  });

  it("turns minutes into dates and back", () => {
    const date = { year: 2026, month: 9, day: 29 };
    const minute = g.dayOf(date) * g.perDay + 13 * 60;
    expect(g.dateOf(minute)).toEqual(date);
    expect(g.dateOf(0)).toEqual({ year: 1, month: 0, day: 1 });
    expect(g.dateOf(-1)).toEqual({ year: -1, month: 11, day: 31 });
  });

  it("names years by era, counting back before the epoch", () => {
    expect(g.yearLabel(2026)).toBe("2026 AD");
    expect(g.yearLabel(-44)).toBe("44 BC");
  });

  it("puts a month only in the years its interval selects", () => {
    const festival = workOut({ ...gregorian, months: [...gregorian.months, { id: "f", name: "Festival", length: 5, interval: 4, offset: 0 }] });
    expect(festival.monthsOf(2024).map((m) => m.name)).toContain("Festival");
    expect(festival.monthsOf(2025).map((m) => m.name)).not.toContain("Festival");
  });
});
