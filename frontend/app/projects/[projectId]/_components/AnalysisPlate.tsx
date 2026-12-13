import { useState, useRef, useEffect, type ReactNode } from "react";
import DownloadMenu, { type DownloadMenuItem } from "./DownloadMenu";
import { downloadSvg, downloadSvgPng, downloadCsv } from "../_lib/downloads";
import { FIG_INK, FIG_FONT, FIG_BLUES, interpolateRamp, FIG_GRID, FIG_MUTED } from "./figureTheme";
import type { Job } from "./insights.worker";
import type { architecture, robustness } from "../_lib/regulatoryInsights";
import { InsightPanel } from "./InsightPrimitives";

export const field =
  "h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 font-medium min-w-0 max-w-full";
export const action =
  "rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50";
export const link = "font-bold text-brand hover:underline underline-offset-4";
export const note = "text-[13px] leading-5 text-slate-600";
export const blue = (value: number) => interpolateRamp(FIG_BLUES, value);
export const pct = (v: number) => Math.round(v * 100) + "%";
export const short = (value: string, max = 16) => (value.length > max ? value.slice(0, max - 1) + "…" : value);
export const round = (n: number) => Number(n.toPrecision(3));
export type Rows = (string | number | null | undefined)[][];

export function useCalculation<T extends Job>(job: T) {
  type Result = ReturnType<T["kind"] extends "architecture" ? typeof architecture : typeof robustness>;
  const [state, set] = useState<{ job: Job; error?: string; value?: Result }>();
  useEffect(() => {
    const worker = new Worker(new URL("./insights.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      set({ ...data, job });
      worker.terminate();
    };
    worker.onerror = () => {
      set({ job, error: "Calculation interrupted. Reopen the view to retry." });
      worker.terminate();
    };
    worker.postMessage(job);
    return () => worker.terminate();
  }, [job]);
  return state?.job === job ? state : { value: undefined, error: undefined };
}

export function Plate({
  name,
  title,
  description,
  children,
  rows,
  controls,
  caption,
  height,
  width = 1060,
  csvLabel = "Data table",
  moreDownloads = [],
  extra,
}: {
  name: string;
  title: string;
  description?: string;
  children: ReactNode;
  rows: Rows;
  controls?: ReactNode;
  caption: ReactNode;
  height: number;
  width?: number;
  csvLabel?: string;
  moreDownloads?: DownloadMenuItem[];
  extra?: ReactNode;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [fit, setFit] = useState(false);
  return (
    <InsightPanel
      title={title}
      description={description}
      aside={
        <DownloadMenu
          ariaLabel={"Export " + title}
          items={[
            {
              label: "Editable figure",
              format: "SVG",
              onSelect: () => downloadSvg(ref.current!, name + ".svg"),
            },
            {
              label: "High resolution",
              format: "PNG",
              onSelect: () => downloadSvgPng(ref.current!, name + ".png", 4),
            },
            { label: csvLabel, format: "CSV", onSelect: () => downloadCsv(name + ".csv", rows) },
            ...moreDownloads,
          ]}
        />
      }
    >
      {controls ? <div className="mb-4 flex flex-wrap items-center gap-3">{controls}</div> : null}
      <div className="mb-2 flex items-center justify-between text-xs text-slate-500 lg:hidden">
        <span>{fit ? "Full figure" : "Scroll to inspect the figure ↔"}</span>
        <button type="button" className={link + " py-2"} onClick={() => setFit(!fit)}>
          {fit ? "Actual size" : "Fit width"}
        </button>
      </div>
      <div
        className="overflow-x-auto overscroll-x-contain"
        tabIndex={0}
        role="region"
        aria-label={title + " figure"}
      >
        <svg
          ref={ref}
          role="img"
          aria-label={title}
          viewBox={"0 0 " + width + " " + height}
          style={{ fontFamily: FIG_FONT, fontVariantNumeric: "tabular-nums" }}
          className={fit ? "block w-full" : "block w-full min-w-[850px]"}
          fill={FIG_INK}
          fontSize="12"
        >
          <title>{title}</title>
          <rect width={width} height={height} fill="white" data-export-background="true" />
          {children}
        </svg>
      </div>
      <div className={"mt-4 border-t border-slate-200 pt-3 " + note}>{caption}</div>
      {extra}
    </InsightPanel>
  );
}

export function Label({
  x,
  y,
  letter,
  children,
}: {
  x: number;
  y: number;
  letter: string;
  children: ReactNode;
}) {
  return (
    <g transform={"translate(" + x + " " + y + ")"}>
      <text fontSize="20" fontWeight="bold">
        {letter}
      </text>
      <text x="25" fontWeight="bold" fontSize="14">
        {children}
      </text>
    </g>
  );
}
export function Scale({
  x,
  y,
  color,
  left,
  right,
  width = 90,
}: {
  x: number;
  y: number;
  color: (t: number) => string;
  left: string;
  right: string;
  width?: number;
}) {
  return (
    <g transform={"translate(" + x + " " + y + ")"} fontSize={11} fill={FIG_MUTED}>
      <text textAnchor="end" x={-6}>
        {left}
      </text>
      {Array.from({ length: 40 }, (_, i) => (
        <rect key={i} x={(i * width) / 40} y={-9} width={width / 40 + 0.2} height={9} fill={color(i / 39)} />
      ))}
      <text x={width + 6}>{right}</text>
    </g>
  );
}
export function Axes({
  x,
  y,
  w,
  h,
  x0 = 0,
  x1 = 1,
  y0 = 0,
  y1 = 1,
  xLabel,
  yLabel,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  x0?: number;
  x1?: number;
  y0?: number;
  y1?: number;
  xLabel: string;
  yLabel: string;
}) {
  return (
    <g transform={"translate(" + x + " " + y + ")"} fontSize={11} fill="#454f5a">
      {[0, 0.25, 0.5, 0.75, 1].map((v) => (
        <g key={v}>
          <path d={"M0 " + (h - v * h) + "h" + w + " M" + v * w + " 0v" + h} stroke={FIG_GRID} fill="none" />
          <text x={-7} y={h - v * h + 4} textAnchor="end">
            {round(y0 + v * (y1 - y0))}
          </text>
          <text x={v * w} y={h + 16} textAnchor="middle">
            {round(x0 + v * (x1 - x0))}
          </text>
        </g>
      ))}
      <path d={"M0 0v" + h + "h" + w} stroke="#66717d" fill="none" />
      <text textAnchor="middle" x={w / 2} y={h + 36} fontSize={12}>
        {xLabel}
      </text>
      <text textAnchor="middle" transform={"translate(-47 " + h / 2 + ") rotate(-90)"} fontSize={12}>
        {yLabel}
      </text>
    </g>
  );
}
export function StatLine({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="mb-5 flex flex-wrap gap-x-8 gap-y-2 border-y border-slate-200 py-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs font-medium text-slate-500">{label}</dt>
          <dd className="mt-0.5 text-lg font-bold tabular-nums text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function GenePick({
  label,
  genes,
  value,
  onPick,
}: {
  label: string;
  genes: string[];
  value: string;
  onPick: (gene: string) => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const id = label.replaceAll(" ", "-") + "-choices";
  const list = query === null ? genes : genes.filter((g) => g.toLowerCase().includes(query.toLowerCase()));
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
      {label}
      <input
        className={field + " w-44"}
        list={id}
        value={query ?? value}
        aria-label={label}
        onFocus={(e) => {
          e.currentTarget.select();
          setQuery("");
        }}
        placeholder={value}
        onBlur={() => setQuery(null)}
        onChange={(e) => {
          const v = e.target.value;
          setQuery(v);
          if (genes.includes(v)) {
            onPick(v);
            setQuery(null);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setQuery(null);
            e.currentTarget.blur();
          } else if (e.key === "Enter" && list.length) {
            onPick(query && genes.includes(query) ? query : !query ? value : list[0]);
            setQuery(null);
            e.currentTarget.blur();
          }
        }}
      />
      <datalist id={id}>
        {list.slice(0, 200).map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
    </label>
  );
}
