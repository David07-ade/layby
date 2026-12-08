// Where the payment rail's labels go, so they never overlap.
// One row when every label fits beside its neighbour; two staggered rows when every other label fits;
// otherwise the rail keeps its stations and the labels move into a grid below it.

export type LabelMode = "one" | "two" | "grid";

export interface LabelLayout {
  mode: LabelMode;
  /** left edge of each label in px, clamped so labels stay inside the track */
  left: number[];
  /** "start" | "center" | "end": how the text sits on its station */
  align: ("start" | "center" | "end")[];
}

export function layoutLabels(ats: number[], width: number, labelW: number, gap = 10): LabelLayout {
  const max = Math.max(0, width - labelW);
  const left: number[] = [];
  const align: LabelLayout["align"] = [];
  for (const at of ats) {
    const want = at * width - labelW / 2;
    const l = Math.min(max, Math.max(0, want));
    left.push(l);
    align.push(l <= 0 && want < 0 ? "start" : l >= max && want > max ? "end" : "center");
  }
  const fits = (step: number) => {
    for (let i = 0; i + step < left.length; i++) if (left[i + step] - left[i] < labelW + gap) return false;
    return true;
  };
  if (width <= 0) return { mode: "grid", left, align };
  if (fits(1)) return { mode: "one", left, align };
  if (fits(2)) return { mode: "two", left, align };
  return { mode: "grid", left, align };
}
