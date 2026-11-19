import { describe, expect, it } from "vitest";
import { stackRows, yearStep } from "./timeline.js";

describe("timeline lanes", () => {
  it("puts events that would overlap on rows below each other, reusing rows that are free again", () => {
    const { rows, count } = stackRows([
      { left: 0, right: 100 },
      { left: 50, right: 120 },
      { left: 110, right: 200 },
      { left: 130, right: 150 },
    ]);
    expect(rows).toEqual([0, 1, 0, 1]);
    expect(count).toBe(2);
    expect(stackRows([]).count).toBe(1);
  });

  it("spaces year marks so their labels fit", () => {
    expect(yearStep(100, 80)).toBe(1);
    expect(yearStep(30, 80)).toBe(5);
    expect(yearStep(1, 80)).toBe(100);
    expect(yearStep(0.001, 80)).toBe(100000);
  });
});
