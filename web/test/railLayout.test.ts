import { describe, it, expect } from "vitest";
import { layoutLabels } from "../src/components/railLayout";

const even = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
const noOverlap = (left: number[], w: number, step: number) => {
  for (let i = 0; i + step < left.length; i++) expect(left[i + step] - left[i]).toBeGreaterThanOrEqual(w);
};

describe("rail label layout", () => {
  it("keeps one row when there is room", () => {
    const r = layoutLabels(even(3), 900, 128);
    expect(r.mode).toBe("one");
    noOverlap(r.left, 128, 1);
    expect(r.align[0]).toBe("start");
    expect(r.align[3]).toBe("end");
  });
  it("staggers into two rows when neighbours would touch (the sell preview at 4 payments)", () => {
    // 5 stations on a ~400 px track: neighbours 100 px apart, so every other label
    const r = layoutLabels([0, 0.25, 0.5, 0.75, 1], 400, 112);
    expect(r.mode).toBe("two");
    noOverlap(r.left, 112, 2);
  });
  it("falls back to the grid for 12 payments on a narrow track", () => {
    expect(layoutLabels(even(12), 560, 128).mode).toBe("grid");
  });
  it("labels always stay inside the track", () => {
    const r = layoutLabels(even(6), 700, 128);
    for (const l of r.left) {
      expect(l).toBeGreaterThanOrEqual(0);
      expect(l + 128).toBeLessThanOrEqual(700);
    }
  });
  it("uses the grid before the track is measured", () => {
    expect(layoutLabels(even(3), 0, 128).mode).toBe("grid");
  });
});
