/**
 * Unified publication figure grammar shared across all five result tabs
 * (Network, Comparison, Trajectory, Benchmark, Perturbation).
 *
 * Conventions follow Nature Methods / Nucleic Acids Research / BEELINE:
 *  - Plain Arial/Helvetica typography, tabular numerals, crisp dark ink (#1a1a1a)
 *  - Sequential magnitude: ColorBrewer Blues
 *  - Diverging signed / ratio / alignment: ColorBrewer Blue–White–Red (colorblind-safe)
 *  - Pseudotime: Viridis
 *  - Categorical lineages & clusters: Okabe–Ito / muted Nature categorical palette
 */

export type Rgb = [number, number, number];

export const FIG_FONT = "Arial, Helvetica, sans-serif";
export const FIG_INK = "#1a1a1a";
export const FIG_MUTED = "#6b7580";
export const FIG_FAINT = "#9aa3ab";
export const FIG_GRID = "#e5e7eb";
export const FIG_RULE = "#cbd5e1";
export const FIG_ACCENT = "#1b75a6";

export const FIG_BLUES: Rgb[] = [
  [239, 245, 250],
  [198, 219, 239],
  [107, 174, 214],
  [33, 113, 181],
  [8, 48, 107],
];

/** ColorBrewer RdBu (Blue -> Neutral -> Red), colorblind-safe diverging ramp. */
export const FIG_RDBU: Rgb[] = [
  [33, 102, 172],
  [103, 169, 207],
  [209, 229, 240],
  [247, 247, 247],
  [253, 219, 199],
  [239, 138, 98],
  [178, 24, 43],
];

export const FIG_RDBU_NEG = "#2166ac";
export const FIG_RDBU_POS = "#b2182b";
export const FIG_RDBU_NEUTRAL = "#e2e8f0";

export const FIG_VIRIDIS: Rgb[] = [
  [68, 1, 84],
  [72, 40, 120],
  [62, 74, 137],
  [49, 104, 142],
  [38, 130, 142],
  [31, 158, 137],
  [53, 183, 121],
  [109, 205, 89],
  [180, 222, 44],
  [253, 231, 37],
];

/** Colorblind-safe categorical palette (Okabe–Ito extended with muted journal hues). */
export const FIG_CATEGORICAL: readonly string[] = [
  "#0072b2",
  "#d55e00",
  "#009e73",
  "#cc79a7",
  "#e69f00",
  "#56b4e9",
  "#7b61a8",
  "#8c564b",
  "#4d7c0f",
  "#334155",
];

function rampChannels(stops: readonly Rgb[], t: number): Rgb {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const scaled = clamped * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - index;
  const r = Math.round(stops[index][0] + (stops[index + 1][0] - stops[index][0]) * frac);
  const g = Math.round(stops[index][1] + (stops[index + 1][1] - stops[index][1]) * frac);
  const b = Math.round(stops[index][2] + (stops[index + 1][2] - stops[index][2]) * frac);
  return [r, g, b];
}

export function interpolateRamp(stops: readonly Rgb[], t: number): string {
  return `rgb(${rampChannels(stops, t).join(",")})`;
}

/** Choose black or white by the relative luminance of the actual cell fill. */
export function rampText(stops: readonly Rgb[], t: number) {
  const [r, g, b] = rampChannels(stops, t).map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

/** Map a signed value in [-limit, +limit] onto the ColorBrewer RdBu ramp. */
export function divergingRdBu(value: number, limit: number): string {
  const safeLimit = limit > 0 ? limit : 1;
  const normalized = 0.5 + 0.5 * Math.max(-1, Math.min(1, value / safeLimit));
  return interpolateRamp(FIG_RDBU, normalized);
}

/** Shared button & panel-anatomy classes for all five result tabs. */
export const HELP_TRIGGER_CLASS =
  "tap-target inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 text-xs font-extrabold leading-none text-slate-500 transition hover:border-brand/45 hover:bg-brand-soft hover:text-brand";

export const PANEL_INDEX_CLASS =
  "inline-flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-lg bg-slate-100 px-1.5 font-sans text-xs font-bold tracking-tight text-slate-600";

export const FIGURE_CAPTION_CLASS =
  "mt-3 border-t border-slate-100 pt-2.5 text-xs leading-5 text-slate-500";

export const field =
  "h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 font-medium min-w-0 max-w-full";
export const link = "font-bold text-brand hover:underline underline-offset-4";
export const note = "text-[13px] leading-5 text-slate-600";
export const short = (value: string, max = 16) => (value.length > max ? value.slice(0, max - 1) + "…" : value);
