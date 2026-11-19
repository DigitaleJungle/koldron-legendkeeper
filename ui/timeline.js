// Laying out a timeline's lanes view: events that would overlap in a lane go on rows below each other, and year marks
// on the axis are spaced so their labels don't run into each other.

/** For each item (left edge and right edge in pixels, sorted by left edge), the row it goes on: the first row whose
 * last item ends before it starts. */
export function stackRows(items) {
  const ends = [];
  const rows = items.map(({ left, right }) => {
    let row = ends.findIndex((end) => end <= left);
    if (row === -1) row = ends.push(0) - 1;
    ends[row] = right;
    return row;
  });
  return { rows, count: Math.max(1, ends.length) };
}

/** The smallest of 1, 2, 5, 10, 20, 50… years whose marks are at least `minGap` pixels apart, a year being `yearPx`. */
export function yearStep(yearPx, minGap) {
  for (let scale = 1; ; scale *= 10) {
    for (const step of [1, 2, 5]) if (step * scale * yearPx >= minGap || step * scale >= 1e9) return step * scale;
  }
}
