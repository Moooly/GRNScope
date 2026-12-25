"use client";

import type { KeyboardEvent, RefObject } from "react";
import { FIG_FONT, FIG_GRID, FIG_INK, FIG_MUTED, FIG_RULE } from "./figureTheme";
import { useContainerWidth } from "./InsightPrimitives";

export type ScatterPoint = {
  id: string;
  x: number;
  y: number;
  color: string;
  /** Known regulators are diamonds, as in the network. */
  diamond?: boolean;
  description: string;
};

type Box = [left: number, top: number, right: number, bottom: number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

function ticksFor(low: number, high: number) {
  const rough = (high - low) / 5 || 1;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map(n => n * size).find(n => n >= rough)!;
  const ticks = [];
  for (let i = Math.ceil(low / step - 1e-6); i * step <= high + 1e-6; i++) ticks.push(Number((i * step).toFixed(6)));
  return ticks;
}

/**
 * One dot per gene. `reference` draws what "no difference" looks like: the
 * diagonal when both axes are groups, or both zero lines when they are changes.
 */
export default function DifferentialScatter({ points, reference, xLabel, yLabel, corners, label, selected, onSelect, svgRef }: {
  /** Most important first: labels are placed in this order. */
  points: ScatterPoint[];
  reference: "diagonal" | "zero";
  xLabel: string;
  yLabel: string;
  corners?: { top: string; bottom: string };
  label: string;
  selected: string | null;
  onSelect: (id: string) => void;
  svgRef: RefObject<SVGSVGElement | null>;
}) {
  const [width, measure] = useContainerWidth();
  const w = Math.max(280, width || 640);
  const h = Math.min(440, Math.max(320, w * 0.62));
  const [left, right, top, bottom] = [54, w - 14, 12, h - 48];
  const range = (values: number[]): [number, number] => {
    const [low, high] = [Math.min(...values, 0), Math.max(...values, 0)];
    const room = (high - low || 1) * 0.07;
    return [low < 0 ? low - room : 0, high + room];
  };
  const both = points.flatMap(p => [p.x, p.y]);
  const [x0, x1] = range(reference === "diagonal" ? both : points.map(p => p.x));
  const [y0, y1] = range(reference === "diagonal" ? both : points.map(p => p.y));
  // Dots at zero would otherwise sit on the axis itself.
  const inset = 9;
  const x = (value: number) => left + inset + ((value - x0) / (x1 - x0)) * (right - left - inset);
  const y = (value: number) => bottom - inset - ((value - y0) / (y1 - y0)) * (bottom - top - inset);

  const dots: Box[] = points.map(p => [x(p.x) - 5, y(p.y) - 5, x(p.x) + 5, y(p.y) + 5]);
  // Corner labels hug the diagonal, where large changes never are.
  const cornerAt = { top: [x(x1 * 0.84), top + 14], bottom: [right - 6, y(y1 * 0.7)] };
  const taken: Box[] = corners ? (["top", "bottom"] as const).map(key => {
    const [cx, cy] = cornerAt[key];
    return [cx - corners[key].length * 7, cy - 12, cx, cy + 4];
  }) : [];
  const labels = new Map<string, { x: number; y: number; anchor: "start" | "end" | "middle" }>();
  const ordered = [...points.filter(p => p.id === selected), ...points.filter(p => p.id !== selected)];
  for (const point of ordered) {
    const [cx, cy, size] = [x(point.x), y(point.y), point.id.length * 7 + 2];
    const options = [
      { x: cx + 9, y: cy + 4, anchor: "start" as const, box: [cx + 8, cy - 7, cx + 9 + size, cy + 7] as Box },
      { x: cx - 9, y: cy + 4, anchor: "end" as const, box: [cx - 9 - size, cy - 7, cx - 8, cy + 7] as Box },
      { x: cx, y: cy - 10, anchor: "middle" as const, box: [cx - size / 2, cy - 21, cx + size / 2, cy - 7] as Box },
      { x: cx, y: cy + 19, anchor: "middle" as const, box: [cx - size / 2, cy + 8, cx + size / 2, cy + 22] as Box },
    ];
    const free = options.find(({ box }) =>
      box[0] >= left && box[2] <= right && box[1] >= top - 6 && box[3] <= bottom
      && !taken.some(other => overlaps(box, other)) && !dots.some(dot => overlaps(box, dot)));
    const place = free ?? (point.id === selected ? options.find(({ box }) => box[0] >= left && box[2] <= right) : undefined);
    if (!place) continue;
    taken.push(place.box);
    labels.set(point.id, place);
  }
  const press = (event: KeyboardEvent, id: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect(id);
  };
  return (
    <div ref={measure}>
      <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} className="block w-full" role="group" aria-label={label} fontSize={12} fill={FIG_INK} style={{ fontFamily: FIG_FONT, fontVariantNumeric: "tabular-nums" }}>
        {ticksFor(x0, x1).map(tick => (
          <g key={`x${tick}`}>
            <path d={`M${x(tick)} ${top}V${bottom}`} stroke={FIG_GRID} />
            <text x={x(tick)} y={bottom + 16} textAnchor="middle" fontSize={11} fill={FIG_MUTED}>{String(tick).replace("-", "−")}</text>
          </g>
        ))}
        {ticksFor(y0, y1).map(tick => (
          <g key={`y${tick}`}>
            <path d={`M${left} ${y(tick)}H${right}`} stroke={FIG_GRID} />
            <text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize={11} fill={FIG_MUTED}>{String(tick).replace("-", "−")}</text>
          </g>
        ))}
        <path d={`M${left} ${top}V${bottom}H${right}`} stroke={FIG_RULE} fill="none" />
        {reference === "diagonal"
          ? <path d={`M${x(x0)} ${y(y0)}L${x(x1)} ${y(y1)}`} stroke={FIG_MUTED} strokeDasharray="5 4" />
          : <path d={`M${x(0)} ${top}V${bottom}M${left} ${y(0)}H${right}`} stroke={FIG_MUTED} />}
        {corners ? (
          <g fill={FIG_MUTED} stroke="white" strokeWidth={3} paintOrder="stroke">
            <text x={cornerAt.top[0]} y={cornerAt.top[1]} textAnchor="end">{corners.top}</text>
            <text x={cornerAt.bottom[0]} y={cornerAt.bottom[1]} textAnchor="end">{corners.bottom}</text>
          </g>
        ) : null}
        <text x={(left + right) / 2} y={h - 10} textAnchor="middle" fill={FIG_MUTED}>{xLabel}</text>
        <text transform={`translate(14 ${(top + bottom) / 2}) rotate(-90)`} textAnchor="middle" fill={FIG_MUTED}>{yLabel}</text>
        {[...ordered].reverse().map(point => {
          const [cx, cy, active] = [x(point.x), y(point.y), point.id === selected];
          const at = labels.get(point.id);
          const size = active ? 7.5 : 5;
          return (
            <g key={point.id} role="button" tabIndex={0} aria-pressed={active} aria-label={point.description} onClick={() => onSelect(point.id)} onKeyDown={event => press(event, point.id)} className="group cursor-pointer outline-none">
              <title>{point.description}</title>
              <circle data-ui cx={cx} cy={cy} r={12} className="fill-transparent group-hover:fill-slate-200/60 group-focus-visible:fill-slate-300/70" />
              {point.diamond
                ? <path d={`M${cx} ${cy - size - 1.5}l${size + 1.5} ${size + 1.5}l${-size - 1.5} ${size + 1.5}l${-size - 1.5} ${-size - 1.5}z`} fill={point.color} stroke={active ? FIG_INK : "white"} strokeWidth={1.5} />
                : <circle cx={cx} cy={cy} r={size} fill={point.color} stroke={active ? FIG_INK : "white"} strokeWidth={1.5} />}
              {at ? <text x={at.x} y={at.y} textAnchor={at.anchor} fontSize={11} fontWeight={active ? "bold" : "normal"} stroke="white" strokeWidth={3} paintOrder="stroke" data-export-weight="normal">{point.id}</text> : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
