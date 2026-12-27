"use client";

import { FIG_RDBU as DIVERGING, interpolateRamp as ramp, rampText, type Rgb } from "./figureTheme";
import { FigureSvg } from "./FigureReveal";
import ScrollX from "./ScrollX";

/**
 * Benchmark figures in the style of BEELINE (Pratapa et al., Nature Methods
 * 2020) and the dynbenchmark summary: plain SVG, one unit per pixel, Arial,
 * so downloads match what is on screen.
 */

import { useState, type Ref } from "react";
import type { BootstrapBenchmark } from "../_lib/types";
import { useContainerWidth as useWidth } from "./InsightPrimitives";

const FONT = "Arial, Helvetica, sans-serif";
const INK = "#1a1a1a";
const MUTED = "#6b7580";
const FAINT = "#687785";
const BELOW = "#d5d9dd";
const CONSENSUS = "#0072b2";
const WARN = "#d55e00";

const BLUES: Rgb[] = [[198, 219, 239], [107, 174, 214], [33, 113, 181], [8, 48, 107]];
const ORANGES: Rgb[] = [[253, 208, 162], [253, 141, 60], [217, 72, 1], [127, 39, 4]];
const GREENS: Rgb[] = [[199, 233, 192], [116, 196, 118], [35, 139, 69], [0, 68, 27]];
const PURPLES: Rgb[] = [[218, 218, 235], [158, 154, 200], [106, 81, 163], [63, 0, 125]];
export type CurvePoint = { x: number; y: number };

export type FigureRow = {
  id: string;
  consensus?: boolean;
  auprcRatio: number;
  eprRatio: number;
  auroc: number;
  activation: number | null;
  inhibition: number | null;
  stability: number | null;
  runtime: number | null;
  bootstrap?: BootstrapBenchmark | null;
  pr: CurvePoint[];
  roc: CurvePoint[];
};

const label = (row: FigureRow) => (row.consensus ? "Consensus" : row.id);

/** Mean rank over AUPRC ratio, early precision ratio and AUROC (1 = best). */
export function overallRanks(rows: FigureRow[]) {
  const rank = (key: "auprcRatio" | "eprRatio" | "auroc") =>
    rows.map((row) => 1 + rows.filter((other) => other[key] > row[key]).length);
  const a = rank("auprcRatio");
  const b = rank("eprRatio");
  const c = rank("auroc");
  return new Map(rows.map((row, index) => [row.id, (a[index] + b[index] + c[index]) / 3]));
}

/* ------------------------------------------------------------------ */
/* Summary heatmap                                                     */
/* ------------------------------------------------------------------ */

type SummaryColumn = {
  group: string;
  key: "auprcRatio" | "eprRatio" | "auroc" | "activation" | "inhibition" | "stability" | "runtime";
  title: string[];
  random: number;
  palette: Rgb[];
};

export function SummaryHeatmap({
  rows,
  showSigned,
  showStability,
  svgRef,
}: {
  rows: FigureRow[];
  showSigned: boolean;
  showStability: boolean;
  svgRef?: Ref<SVGSVGElement>;
}) {
  // Without saved bootstrap runs the range column would only say "unavailable".
  const showStats = rows.some((row) => (row.bootstrap?.run_count ?? 0) > 0);
  const [boxWidth, measure] = useWidth();
  const columns: SummaryColumn[] = [
    { group: "Accuracy", key: "auprcRatio", title: ["AUPRC", "ratio"], random: 1, palette: BLUES },
    { group: "Accuracy", key: "eprRatio", title: ["Early precision", "ratio"], random: 1, palette: BLUES },
    { group: "Accuracy", key: "auroc", title: ["AUROC"], random: 0.5, palette: BLUES },
    ...(showSigned
      ? ([
          { group: "Signed edges", key: "activation", title: ["Activation", "EPR"], random: 1, palette: ORANGES },
          { group: "Signed edges", key: "inhibition", title: ["Inhibition", "EPR"], random: 1, palette: ORANGES },
        ] as SummaryColumn[])
      : []),
    ...(showStability ? ([{ group: "Stability", key: "stability", title: ["Median ρ", "across runs"], random: -Infinity, palette: GREENS }] as SummaryColumn[]) : []),
    // Wall-clock time of this project's run: lower is better, so the fastest method gets the largest, darkest circle.
    ...(rows.some((row) => (row.runtime ?? 0) > 0) ? ([{ group: "Runtime", key: "runtime", title: ["Runtime"], random: -Infinity, palette: PURPLES }] as SummaryColumn[]) : []),
  ];
  const methods = rows.filter((row) => !row.consensus);
  const consensus = rows.find((row) => row.consensus) ?? null;
  const ranks = overallRanks(rows);
  const ordered = [...methods].sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0) || b.auprcRatio - a.auprcRatio);
  const display = consensus ? [...ordered, consensus] : ordered;
  const maxRank = rows.length;

  const nameW = Math.min(170, 24 + Math.max(...display.map((row) => label(row).length)) * 7.4);
  const rankW = 132;
  // Fill the panel: spare width widens the metric columns first, then the
  // bootstrap range track, each up to a comfortable maximum.
  const baseW = nameW + rankW + 18 + columns.length * 84 + 3 * 18 + (showStats ? 26 + 180 + 14 + 112 + 50 : 8);
  const spare = Math.max(0, (boxWidth || baseW) - baseW - 4);
  const colW = 84 + Math.min(36, (spare * 0.55) / columns.length);
  const forestExtra = Math.min(160, spare - (colW - 84) * columns.length);
  const groupGap = 18;
  const rowH = 32;
  const top = 72;
  const consensusGap = consensus ? 10 : 0;
  const colX: number[] = [];
  let x = nameW + rankW + 18;
  columns.forEach((column, index) => {
    if (index && columns[index - 1].group !== column.group) x += groupGap;
    colX.push(x);
    x += colW;
  });
  const colGroups: Array<{ label: string; startX: number; endX: number }> = [];
  columns.forEach((column, index) => {
    const prev = colGroups[colGroups.length - 1];
    if (prev && prev.label === column.group) {
      prev.endX = colX[index] + colW;
    } else {
      colGroups.push({ label: column.group, startX: colX[index], endX: colX[index] + colW });
    }
  });
  // Descriptive median and observed range of scores from saved bootstrap fits.
  const forestX = x + groupGap + 8;
  const forestW = 180 + Math.max(0, forestExtra);
  // Axis spans the data (and 1×, random), not 0 to max, so the intervals use the width.
  const ciValues = rows.flatMap((row) => (row.bootstrap?.run_count && row.bootstrap.minimum !== null && row.bootstrap.maximum !== null ? [row.bootstrap.minimum, row.bootstrap.maximum] : []));
  const ciMin = showStats ? Math.max(0, Math.min(1, Math.floor(Math.min(1, ...ciValues) * 4) / 4 - 0.25)) : 0;
  const ciMax = showStats ? Math.max(1.5, Math.ceil(Math.max(1, ...ciValues) * 4) / 4 + 0.25) : 2;
  const ciStep = ciMax - ciMin > 2 ? 0.5 : 0.25;
  const fx = (value: number) => forestX + ((Math.max(ciMin, Math.min(ciMax, value)) - ciMin) / (ciMax - ciMin)) * forestW;
  const ciTextX = forestX + forestW + 14;
  const pX = ciTextX + 112;
  const W = showStats ? pX + 50 : x + 8;
  const axisH = (showStats ? 34 : 0) + 26;
  const H = top + display.length * rowH + consensusGap + 12 + axisH;
  const rowY = (index: number) => top + index * rowH + (consensus && index === display.length - 1 ? consensusGap : 0);

  return (
    <ScrollX measure={measure} label="Benchmark summary figure" stickyWidth={nameW + 4}>
    <FigureSvg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: "block", marginInline: "auto" }} fontFamily={FONT} role="img" data-figure-caption={`Performance against the reference network · ${methods.length} methods${consensus ? " and consensus" : ""}`} aria-label="Benchmark summary heatmap">
      <rect width={W} height={H} fill="#ffffff" />
      {display.map((row, index) =>
        index % 2 === 0 && !row.consensus ? <rect key={row.id} x={0} y={rowY(index)} width={W} height={rowH} fill="#f6f8fa" /> : null,
      )}
      {consensus ? (
        <>
          <line x1={0} x2={W} y1={rowY(display.length - 1) - consensusGap / 2} y2={rowY(display.length - 1) - consensusGap / 2} stroke="#c9ced3" strokeDasharray="3 3" />
          <rect x={0} y={rowY(display.length - 1)} width={W} height={rowH} fill="#eaf3f9" />
        </>
      ) : null}
      <text x="8" y={H - 6} fontSize="11" fill={MUTED}>
        Mean rank across accuracy metrics · Grey indicates scores at or below chance
        {showStats && " · Bootstrap AUPRC ratio · Individual fits, median and range"}
      </text>
      <text x={nameW + 8} y={top - 10} fontSize="11" fill={MUTED}>Overall rank</text>
      {colGroups.map((group) => (
        <g key={group.label}>
          <text
            x={(group.startX + group.endX) / 2}
            y={14}
            fontSize="10"
            fontWeight="700"
            letterSpacing="0.06em"
            textAnchor="middle"
            fill={MUTED}
          >
            {group.label.toUpperCase()}
          </text>
          <line
            x1={group.startX + 4}
            x2={group.endX - 4}
            y1={20}
            y2={20}
            stroke="#cbd5e1"
            strokeWidth="1"
          />
        </g>
      ))}
      {showStats ? (
        <g>
          <text x={(forestX + pX + 50) / 2} y={14} fontSize="10" fontWeight="700" letterSpacing="0.06em" textAnchor="middle" fill={MUTED}>
            BOOTSTRAP RANGE
          </text>
          <line x1={forestX} x2={pX + 50} y1={20} y2={20} stroke="#cbd5e1" strokeWidth="1" />
          <text x={ciTextX + 50} y={38} fontSize="11" textAnchor="middle" fill={INK}>
            <tspan x={ciTextX + 50}>Median ratio</tspan>
            <tspan x={ciTextX + 50} dy={13}>[min–max]</tspan>
          </text>
          <text x={forestX + forestW / 2} y={38} fontSize="11" textAnchor="middle" fill={INK}>
            <tspan x={forestX + forestW / 2}>AUPRC ratio</tspan>
            <tspan x={forestX + forestW / 2} dy={13}>bootstrap range</tspan>
          </text>
          <text x={pX + 30} y={38} fontSize="11" textAnchor="middle" fill={INK}>
            <tspan x={pX + 30}>Runs</tspan>
            <tspan x={pX + 30} dy={13}>scored</tspan>
          </text>
          <line x1={fx(1)} x2={fx(1)} y1={top} y2={top + display.length * rowH + consensusGap} stroke={FAINT} strokeDasharray="4 3" />
          {(() => {
            const y = top + display.length * rowH + consensusGap + 6;
            const ticks: number[] = [];
            for (let v = Math.ceil(ciMin / ciStep) * ciStep; v <= ciMax + 1e-9; v += ciStep) ticks.push(Number(v.toFixed(2)));
            return (
              <g>
                <line x1={fx(ciMin)} x2={fx(ciMax)} y1={y} y2={y} stroke={INK} />
                {ticks.map((tick) => (
                  <g key={tick}>
                    <line x1={fx(tick)} x2={fx(tick)} y1={y} y2={y + 4} stroke={INK} />
                    <text x={fx(tick)} y={y + 16} fontSize="10.5" textAnchor="middle" fill={INK}>{`${tick}×`}</text>
                  </g>
                ))}
              </g>
            );
          })()}
        </g>
      ) : null}
      {columns.map((column, index) => (
        <text key={column.key} x={colX[index] + colW / 2} y={38} fontSize="11" textAnchor="middle" fill={INK}>
          {column.title.map((line, lineIndex) => (
            <tspan key={line} x={colX[index] + colW / 2} dy={lineIndex ? 13 : 0}>{line}</tspan>
          ))}
        </text>
      ))}
      {display.map((row, index) => {
        const y = rowY(index) + rowH / 2;
        const rank = ranks.get(row.id) ?? maxRank;
        const barW = (1 - (rank - 1) / Math.max(1, maxRank - 1)) * (rankW - 40) + 6;
        return (
          <g key={row.id} data-plot-enter="fade">
            <text x={nameW} y={y + 4} fontSize="12.5" textAnchor="end" fill={row.consensus ? CONSENSUS : INK} fontWeight={row.consensus || index < 3 ? 700 : 400}>
              {row.consensus ? "Consensus" : row.id}
            </text>
            <rect data-plot-enter="right" x={nameW + 8} y={y - 7} width={barW} height={14} fill={row.consensus ? CONSENSUS : "#3b3b3b"} />
            <text x={nameW + 14 + barW} y={y + 4} fontSize="11" fill={INK}>{rank.toFixed(1)}</text>
            {columns.map((column, columnIndex) => {
              const value = row[column.key];
              const cx = colX[columnIndex] + colW / 2;
              if (value === null || value === undefined || (column.key === "runtime" && value <= 0)) {
                return <text key={column.key} x={cx} y={y + 4} fontSize="11" textAnchor="middle" fill={FAINT}>n/a</text>;
              }
              if (column.key === "runtime") {
                const times = rows.map((other) => other.runtime).filter((v): v is number => v !== null && v > 0).map(Math.log10);
                const fast = Math.min(...times);
                const slow = Math.max(...times);
                const t = slow > fast ? 1 - (Math.log10(value) - fast) / (slow - fast) : 1;
                return (
                  <g key={column.key}>
                    <title>{`${label(row)} · Runtime: ${formatSeconds(value)} (${value.toFixed(1)} s)`}</title>
                    <circle data-plot-enter="pop" cx={cx - 20} cy={y} r={6 + t * 8} fill={ramp(PURPLES, t)} />
                    <text x={cx - 2} y={y + 4} fontSize="11" fill={INK}>{formatSeconds(value)}</text>
                  </g>
                );
              }
              const all = rows.map((other) => other[column.key]).filter((v): v is number => v !== null && v !== undefined);
              const hi = Math.max(...all);
              const lo = Number.isFinite(column.random) ? column.random : Math.min(...all);
              const above = value > column.random;
              const t = above ? (value - lo) / Math.max(1e-9, hi - lo) : 0;
              return (
                <g key={column.key}>
                  <title>{`${label(row)} · ${column.title.join(" ")}: ${value.toFixed(3)}${above ? "" : " (not better than random)"}`}</title>
                  <circle data-plot-enter="pop" cx={cx - 16} cy={y} r={above ? 6 + t * 8 : 4.5} fill={above ? ramp(column.palette, t) : BELOW} />
                  <text x={cx + 2} y={y + 4} fontSize="11" fill={above ? INK : FAINT}>{value.toFixed(2)}</text>
                </g>
              );
            })}
            {showStats ? (() => {
              const b = row.bootstrap;
              const usable = b && b.run_count > 0 && b.median !== null && b.minimum !== null && b.maximum !== null;
              if (!usable) return <g>
                <title>{`${label(row)}: saved bootstrap performance unavailable`}</title>
                <text x={forestX + forestW / 2} y={y + 4} fontSize="11" textAnchor="middle" fill={FAINT}>unavailable</text>
                <text x={ciTextX + 50} y={y + 4} fontSize="11" textAnchor="middle" fill={FAINT}>n/a</text>
                <text x={pX + 30} y={y + 4} fontSize="11" textAnchor="middle" fill={FAINT}>{row.consensus ? "n/a" : "0"}</text>
              </g>;
              const lo = b.minimum!, hi = b.maximum!, mid = b.median!;
              const color = row.consensus ? CONSENSUS : INK;
              return (
                <g>
                  <title>{`${label(row)}: median bootstrap AUPRC ratio ${mid.toFixed(2)}×; observed range ${lo.toFixed(2)}–${hi.toFixed(2)}; ${b.run_count} scored runs${b.unavailable_run_count ? `; ${b.unavailable_run_count} unavailable` : ""}. Not a confidence interval.`}</title>
                  {b.run_count > 1 ? <>
                    <line x1={fx(lo)} x2={fx(hi)} y1={y} y2={y} stroke={color} strokeWidth="1.6" />
                    <line x1={fx(lo)} x2={fx(lo)} y1={y - 4} y2={y + 4} stroke={color} strokeWidth="1.6" />
                    <line x1={fx(hi)} x2={fx(hi)} y1={y - 4} y2={y + 4} stroke={color} strokeWidth="1.6" />
                  </> : null}
                  {b.runs?.map((run, i) => (
                    <circle key={run.run_id} cx={fx(run.auprc_ratio)} cy={y + (i % 2 ? 1 : -1) * (7 + i % 4)}
                      r="2.3" fill="#397ca5" fillOpacity=".78" stroke="white" strokeWidth=".5">
                      <title>{`${run.run_id} · ${run.auprc_ratio.toFixed(3)}×`}</title>
                    </circle>
                  ))}
                  <rect x={fx(mid) - 4.5} y={y - 4.5} width={9} height={9} fill={color} />
                  <text x={ciTextX + 50} y={y + 4} fontSize="11" textAnchor="middle" fill={INK}>
                    {b.run_count > 1 ? `${mid.toFixed(2)} [${lo.toFixed(2)}–${hi.toFixed(2)}]` : `${mid.toFixed(2)} [one run]`}
                  </text>
                  <text x={pX + 30} y={y + 4} fontSize="11" textAnchor="middle" fill={INK}>
                    {`${b.run_count}${b.unavailable_run_count ? "*" : ""}`}
                  </text>
                </g>
              );
            })() : null}
          </g>
        );
      })}
    </FigureSvg>
    </ScrollX>
  );
}

/* ------------------------------------------------------------------ */
/* Curve small multiples                                               */
/* ------------------------------------------------------------------ */

export function CurveSmallMultiples({
  rows,
  kind,
  randomBaseline,
  svgRef,
}: {
  rows: FigureRow[];
  kind: "pr" | "roc";
  randomBaseline: number;
  svgRef?: Ref<SVGSVGElement>;
}) {
  const [boxWidth, measure] = useWidth();
  const methods = rows.filter((row) => !row.consensus).sort((a, b) => (kind === "pr" ? b.auprcRatio - a.auprcRatio : b.auroc - a.auroc));
  const consensus = rows.find((row) => row.consensus);
  const display = consensus ? [...methods, consensus] : methods;
  const left = 46;
  const available = Math.max(620, (boxWidth || 1000) - left - 10);
  const cols = Math.max(2, Math.min(5, Math.floor((available + 30) / 230)));
  const gapX = 30;
  const pw = (available - gapX * (cols - 1)) / cols;
  const ph = Math.min(170, pw * 0.72);
  const gapY = 54;
  const top = 55;
  const rowsCount = Math.ceil(display.length / cols);
  const W = left + cols * pw + (cols - 1) * gapX + 10;
  const H = top + rowsCount * (ph + gapY) + 18;
  let yMax = 1;
  if (kind === "pr") {
    let peak = Math.max(0.5, randomBaseline);
    for (const { pr } of display) {
      for (let i = 1; i < pr.length; i++) peak = Math.max(peak, pr[i].y);
    }
    yMax = Math.min(1, Math.ceil(peak * 10) / 10);
  }
  // All panels share scales. Construct each path once in local coordinates.
  const traces = display.map(row => {
    const points = kind === "pr" ? row.pr.slice(1) : row.roc;
    const path = points.map((p, i) => `${i ? "L" : "M"}${(p.x * pw).toFixed(2)} ${(ph - Math.min(yMax, p.y) / yMax * ph).toFixed(2)}`).join("");
    return { points, path };
  });
  return (
    <ScrollX measure={measure} label="Benchmark curves">
      <FigureSvg ref={svgRef} data-figure-caption={kind === "pr" ? "Precision–recall curves · Ranked by AUPRC ratio" : "Receiver operating characteristic curves · Ranked by AUROC"} viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: "block" }} fontFamily={FONT} role="img" aria-label={kind === "pr" ? "Precision–recall curve for each method" : "ROC curve for each method"}>
        <rect width={W} height={H} fill="#ffffff" />
        <g transform={`translate(${left} 10)`} fill={INK} fontSize="11">
          <path d="M0 0h26" stroke={INK} strokeWidth="2" />
          <text x="33" y="4">Focal method</text>
          <path d="M125 0h26" stroke="#b8c5cf" strokeWidth="1.6" />
          <text x="158" y="4">Other methods</text>
          <path d="M258 0h26" stroke={WARN} strokeWidth="1.4" strokeDasharray="4 3" />
          <text x="291" y="4">{kind === "pr" ? `Random precision = ${randomBaseline.toFixed(3)}` : "Random classifier"}</text>
          {consensus && <><path d="M464 0h26" stroke={CONSENSUS} strokeWidth="2" /><text x="497" y="4">Consensus</text></>}
        </g>
        {display.map((row, index) => {
          const ox = left + (index % cols) * (pw + gapX);
          const oy = top + Math.floor(index / cols) * (ph + gapY);
          const sx = (v: number) => ox + v * pw;
          const sy = (v: number) => oy + ph - (Math.min(yMax, v) / yMax) * ph;
          const { path, points } = traces[index];
          const color = row.consensus ? CONSENSUS : INK;
          const metric = kind === "pr" ? `AUPRC ratio ${row.auprcRatio.toFixed(2)}` : `AUROC ${row.auroc.toFixed(3)}`;
          return (
            <g key={row.id}>
              <text x={ox} y={oy - 9} fontSize="12.5" fontWeight="700" fill={row.consensus ? CONSENSUS : INK}>{label(row)}</text>
              <text x={ox + pw} y={oy - 9} fontSize="11" textAnchor="end" fill={MUTED}>{metric}</text>
              <path d={`M${ox} ${oy}V${oy + ph}H${ox + pw}`} fill="none" stroke={INK} strokeWidth="0.9" />
              {[0, yMax / 2, yMax].map((v) => (
                <g key={v}>
                  <line x1={ox - 3} x2={ox} y1={sy(v)} y2={sy(v)} stroke={INK} strokeWidth="0.9" />
                  {index % cols === 0 ? <text x={ox - 6} y={sy(v) + 3.5} fontSize="10" textAnchor="end" fill={INK}>{Number(v.toFixed(2))}</text> : null}
                </g>
              ))}
              {[0, 0.5, 1].map((v) => (
                <g key={v}>
                  <line x1={sx(v)} x2={sx(v)} y1={oy + ph} y2={oy + ph + 3} stroke={INK} strokeWidth="0.9" />
                  <text x={sx(v)} y={oy + ph + 14} fontSize="10" textAnchor="middle" fill={INK}>{v}</text>
                </g>
              ))}
              <g transform={`translate(${ox} ${oy})`}>
                <path d={`M0 ${ph / 2}H${pw}M${pw / 2} 0V${ph}`} fill="none" stroke="#e1e6eb" strokeDasharray="2 3" />
                <g data-plot-enter="fade">
                  {traces.map((trace, i) => i !== index && (
                    <path key={display[i].id} d={trace.path} fill="none" stroke="#bac8d4" strokeOpacity=".65" strokeWidth=".85" />
                  ))}
                </g>
                {points.length >= 2 && (
                  <path d={`${path}L${points.at(-1)!.x * pw} ${ph}L${points[0].x * pw} ${ph}Z`} fill={CONSENSUS} fillOpacity=".1" />
                )}
                <path d={kind === "pr" ? `M0 ${sy(randomBaseline) - oy}H${pw}` : `M0 ${ph}L${pw} 0`} stroke={WARN} strokeWidth="1.2" strokeDasharray="4 3" fill="none" />
                <path data-plot-enter="sweep" d={path} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
              </g>
            </g>
          );
        })}
        <text x={left + (W - left) / 2} y={H - 4} fontSize="12" textAnchor="middle" fill={INK}>{kind === "pr" ? "Recall" : "False-positive rate"}</text>
        <text transform={`translate(12 ${top + (rowsCount * (ph + gapY)) / 2}) rotate(-90)`} fontSize="12" textAnchor="middle" fill={INK}>
          {kind === "pr" ? "Precision" : "True-positive rate"}
        </text>
      </FigureSvg>
    </ScrollX>
  );
}

/* ------------------------------------------------------------------ */
/* Runtime formatting                                                  */
/* ------------------------------------------------------------------ */

function formatSeconds(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(seconds < 36000 ? 1 : 0)} h`;
}

/* ------------------------------------------------------------------ */
/* Motif heatmap                                                       */
/* ------------------------------------------------------------------ */

export type MotifRow = { id: string; ratios: [number | null, number | null, number | null] };

export function MotifHeatmap({ rows, reference, svgRef }: { rows: MotifRow[]; reference: number[]; svgRef?: Ref<SVGSVGElement> }) {
  const cols = [
    ["Feedback loops", "A→B→C→A"],
    ["Feed-forward loops", "A→B, A→C, B→C"],
    ["Mutual interactions", "A↔B"],
  ];
  const nameW = Math.min(170, 24 + Math.max(...rows.map((row) => row.id.length)) * 7.4);
  const [boxWidth, measure] = useWidth();
  const cw = Math.min(132, Math.max(112, Math.floor(((boxWidth || 600) - nameW - 92) / cols.length)));
  const rh = 28;
  // 68 leaves room for a two-row legend in the stacked bars beside it, so the rows line up.
  const top = 68;
  const keyX = nameW + 8 + cols.length * cw + 14;
  const W = keyX + 70;
  const H = Math.max(top + rows.length * rh + 12, top + 190);
  const tone = (v: number) => (Math.log2(Math.max(v, 1 / 8)) + 3) / 6;
  return (
    <ScrollX measure={measure} label="Network motif figure" stickyWidth={nameW + 4}>
    <FigureSvg ref={svgRef} data-figure-caption="Motif ratios · Observed count divided by reference count · Log₂ colour scale" viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: "block", marginInline: "auto" }} fontFamily={FONT} role="img" aria-label="Motif counts relative to the reference">
      <rect width={W} height={H} fill="#ffffff" />
      {cols.map(([title, sub], i) => (
        <g key={title}>
          <text x={nameW + 8 + i * cw + cw / 2} y={16} fontSize={cw < 120 ? 11 : 12} fontWeight="700" textAnchor="middle" fill={INK}>{title}</text>
          <text x={nameW + 8 + i * cw + cw / 2} y={33} fontSize="11" textAnchor="middle" fill={MUTED}>{sub}</text>
          <text x={nameW + 8 + i * cw + cw / 2} y="54" fontSize="11.5" textAnchor="middle" fill={INK}>Ref. n = {reference[i]}</text>
        </g>
      ))}
      <g data-plot-enter="fade">
        {rows.map((row, r) => {
          const y = top + r * rh;
          return (
            <g key={row.id}>
              <text x={nameW} y={y + rh / 2 + 4} fontSize="12" textAnchor="end" fill={INK}>{row.id}</text>
              {row.ratios.map((value, i) => {
                const x = nameW + 8 + i * cw;
                if (value === null) {
                  return (
                    <g key={i}>
                      <rect x={x} y={y} width={cw} height={rh} fill="#f1f3f5" stroke="#ffffff" strokeWidth="1.5" />
                      <text x={x + cw / 2} y={y + rh / 2 + 4} fontSize="11" textAnchor="middle" fill={FAINT}>n/a</text>
                    </g>
                  );
                }
                const t = tone(value);
                return (
                  <g key={i}>
                    <title>{`${row.id} · ${cols[i][0]}: ${value.toFixed(3)}× the reference`}</title>
                    <rect x={x} y={y} width={cw} height={rh} fill={ramp(DIVERGING, t)} stroke="#ffffff" strokeWidth="1.5" />
                    <text x={x + cw / 2} y={y + rh / 2 + 4} fontSize="11.5" textAnchor="middle" fill={rampText(DIVERGING, t)}>
                      {value === 0 ? "0" : `${value.toFixed(2)}×`}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </g>
      {Array.from({ length: 60 }, (_, i) => (
        <rect key={i} x={keyX} y={top + 150 - ((i + 1) * 150) / 60} width="12" height={150 / 60 + 0.4} fill={ramp(DIVERGING, i / 59)} />
      ))}
      <text x={keyX + 18} y={top + 4} fontSize="11" fill={INK}>≥8×</text>
      <text x={keyX + 18} y={top + 79} fontSize="11" fill={INK}>1×</text>
      {[4, 2, 0.5, 0.25].map(v => <text key={v} x={keyX + 18} y={top + 79 - Math.log2(v) * 25} fontSize="11" fill={INK}>{v}×</text>)}
      <text x={keyX + 18} y={top + 154} fontSize="11" fill={INK}>≤⅛×</text>
      <text transform={`translate(${keyX + 60} ${top + 75}) rotate(90)`} fontSize="11" textAnchor="middle" fill={INK}>vs reference</text>
    </FigureSvg>
    </ScrollX>
  );
}

/* ------------------------------------------------------------------ */
/* Stacked bars: path context and direction / sign                     */
/* ------------------------------------------------------------------ */

export type StackRow = { id: string; parts: number[]; note?: string };

export function StackedBars({
  rows,
  categories,
  colors,
  svgRef,
  ariaLabel,
  axis,
  minTop = 50,
}: {
  rows: StackRow[];
  categories: string[];
  colors: string[];
  svgRef?: Ref<SVGSVGElement>;
  ariaLabel: string;
  /**
   * Draw bars as counts on a shared axis instead of stretching each to full width. The last
   * category is the remainder (drawn pale), and each row's note is printed where the
   * other categories end.
   */
  axis?: { max: number; label: string };
  /** Lowest y of the first row; set to line the rows up with a neighbouring figure. */
  minTop?: number;
}) {
  const [boxWidth, measure] = useWidth();
  // The segment under the pointer: it is outlined, its category stays solid in every row, and
  // its value is shown at once in a label above it.
  const [hover, setHover] = useState<{ row: number; part: number } | null>(null);
  const nameW = Math.min(170, 24 + Math.max(...rows.map((row) => row.id.length)) * 7.4);
  // Counts on an axis are labelled inside the bar, so the bars can use the full width.
  const right = axis ? 64 : 120;
  const barW = Math.max(300, Math.min(1100, (boxWidth || 640) - nameW - 10 - right));
  const W = nameW + 10 + barW + right;
  // Row pitch and first-row offset match MotifHeatmap, so the two figures line up side by side.
  const rh = 28;
  const pale = (color: string) => color === "#ffffff" || color === "#f1f3f5" || color === "#eff3ff";
  // Legend: one evenly spaced row when it fits; otherwise aligned columns, never a ragged wrap.
  const itemW = categories.map((name) => 16 + name.length * 5.55);
  const legendW = itemW.reduce((sum, w) => sum + w + 14, -14);
  const oneRow = legendW <= W - 4;
  // Starts at the bars; slides left only when one row would not fit otherwise.
  const legendX = oneRow ? Math.max(2, Math.min(nameW + 10, W - 2 - legendW)) : nameW + 10;
  const colW = Math.max(...itemW) + 24;
  const perRow = oneRow ? categories.length : Math.max(1, Math.min(categories.length, Math.floor((W - nameW - 10) / colW)));
  const legend = categories.map((_, index) =>
    oneRow
      ? { x: itemW.slice(0, index).reduce((sum, w) => sum + w + 14, 0), y: 0 }
      : { x: (index % perRow) * colW, y: Math.floor(index / perRow) * 18 },
  );
  const ly = oneRow ? 0 : Math.floor((categories.length - 1) / perRow) * 18;
  const top = Math.max(minTop, 50 + ly);
  const H = top + rows.length * rh + (axis ? 46 : 12);
  const axisStep = axis ? ([1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((step) => axis.max / step <= 5) ?? Math.ceil(axis.max / 4)) : 0;
  const axisTicks = axis ? [...Array.from({ length: Math.floor(axis.max / axisStep) + 1 }, (_, i) => i * axisStep).filter((v) => axis.max - v >= axisStep * 0.45), axis.max] : [];
  return (
    <ScrollX measure={measure} label={ariaLabel} stickyWidth={nameW + 4}>
    <FigureSvg ref={svgRef} data-figure-caption={ariaLabel} viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ display: "block", marginInline: "auto" }} fontFamily={FONT} role="img" aria-label={ariaLabel}>
      <rect width={W} height={H} fill="#ffffff" />
      {categories.map((name, i) => {
        const x = legendX + legend[i].x;
        const y = top - 42 - ly + legend[i].y;
        return (
          <g key={name} data-chart-series="legend" data-muted={hover && hover.part !== i ? "" : undefined}>
            <rect x={x} y={y} width="11" height="11" fill={colors[i]} stroke={pale(colors[i]) ? "#c9ced3" : "none"} />
            <text x={x + 16} y={y + 10} fontSize="11" fontWeight={hover?.part === i ? 700 : 400} fill={INK}>{name}</text>
          </g>
        );
      })}
      <text x={nameW + 18 + barW} y={top - 6} fontSize="10.5" fill={MUTED}>{axis ? "Pairs" : "Exact / total"}</text>
      {rows.map((row, r) => {
        const y = top + r * rh;
        const total = row.parts.reduce((sum, v) => sum + v, 0);
        const scale = axis ? axis.max : total;
        let x = nameW + 10;
        return (
          <g key={row.id}>
            <text x={nameW} y={y + rh / 2 + 4} fontSize="12" textAnchor="end" fill={INK}>{row.id}</text>
            {total ? (
              <g data-plot-enter="right">{row.parts.map((value, i) => {
                const w = (value / scale) * barW;
                const rect = w > 0 ? (
                  <g key={i}>
                  <rect
                    x={x}
                    y={y + 5}
                    width={w}
                    height={rh - 10}
                    fill={colors[i]}
                    stroke={pale(colors[i]) ? "#d9dde1" : "none"}
                    strokeWidth="0.6"
                    data-chart-series="bar"
                    data-muted={hover && hover.part !== i ? "" : undefined}
                    onMouseEnter={() => setHover({ row: r, part: i })}
                    onMouseLeave={() => setHover(null)}
                  />
                  {w > 10 + String(value).length * 6 && (
                    <text x={x + w / 2} y={y + rh / 2 + 3.5} fontSize="10.5" textAnchor="middle" pointerEvents="none"
                      fill={i < (axis ? 1 : 2) ? "#fff" : INK}>{value}</text>
                  )}
                  </g>
                ) : null;
                x += w;
                return rect;
              })}</g>
            ) : (
              <text x={nameW + 10} y={y + rh / 2 + 4} fontSize="11" fill={FAINT}>none</text>
            )}
            {row.note ? (
              <text x={nameW + 18 + barW} y={y + rh / 2 + 4} fontSize="11" fill={MUTED} pointerEvents="none">{axis || !total ? row.note : `${row.parts[0]} / ${total} (${Math.round(100 * row.parts[0] / total)}%)`}</text>
            ) : null}
          </g>
        );
      })}
      {(() => {
        if (!hover) return null;
        const row = rows[hover.row];
        const total = row.parts.reduce((sum, v) => sum + v, 0);
        const scale = axis ? axis.max : total;
        const value = row.parts[hover.part];
        const x0 = nameW + 10 + (row.parts.slice(0, hover.part).reduce((sum, v) => sum + v, 0) / scale) * barW;
        const w = (value / scale) * barW;
        const y = top + hover.row * rh;
        // A light card above the segment: method, then the category with its colour, then the number.
        const name = categories[hover.part];
        const share = `${value} of ${total} · ${Math.round((value / total) * 100)}%`;
        const nameX = 12 + row.id.length * 6.6 + 12;
        const shareX = nameX + 16 + name.length * 6.3 + 14;
        const boxW = shareX + share.length * 6.5 + 12;
        const boxH = 26;
        const cx = x0 + w / 2;
        const bx = Math.max(2, Math.min(W - boxW - 2, cx - boxW / 2));
        const by = y - boxH - 1;
        return (
          <g data-ui="true" pointerEvents="none">
            <rect x={x0} y={y + 5} width={w} height={rh - 10} fill="none" stroke={INK} strokeWidth="1.8" />
            <g style={{ filter: "drop-shadow(0 2px 5px rgba(15, 23, 42, 0.18))" }}>
              <rect x={bx} y={by} width={boxW} height={boxH} rx="6" fill="#ffffff" stroke="#cfd6dd" />
              <path d={`M${cx - 5} ${by + boxH - 0.5}L${cx} ${by + boxH + 5}L${cx + 5} ${by + boxH - 0.5}Z`} fill="#ffffff" stroke="#cfd6dd" strokeLinejoin="round" />
              <rect x={cx - 5.5} y={by + boxH - 2} width="11" height="2" fill="#ffffff" />
            </g>
            <text x={bx + 12} y={by + 17} fontSize="12" fill={MUTED}>{row.id}</text>
            <rect x={bx + nameX} y={by + 7.5} width="11" height="11" fill={colors[hover.part]} stroke={pale(colors[hover.part]) ? "#c9ced3" : "none"} />
            <text x={bx + nameX + 16} y={by + 17} fontSize="12" fill={INK}>{name}</text>
            <text x={bx + shareX} y={by + 17} fontSize="12" fontWeight="700" fill={INK}>{share}</text>
          </g>
        );
      })()}
      {axis ? (
        <g>
          <line x1={nameW + 10} x2={nameW + 10 + barW} y1={top + rows.length * rh + 4} y2={top + rows.length * rh + 4} stroke={INK} strokeWidth="0.9" />
          {axisTicks.map((tick) => {
            const x = nameW + 10 + (tick / axis.max) * barW;
            return (
              <g key={tick}>
                <line x1={x} x2={x} y1={top + rows.length * rh + 4} y2={top + rows.length * rh + 8} stroke={INK} strokeWidth="0.9" />
                <text x={x} y={top + rows.length * rh + 20} fontSize="10.5" textAnchor="middle" fill={INK}>{tick}</text>
              </g>
            );
          })}
          <text x={nameW + 10 + barW / 2} y={top + rows.length * rh + 38} fontSize="11.5" textAnchor="middle" fill={INK}>{axis.label}</text>
        </g>
      ) : null}
    </FigureSvg>
    </ScrollX>
  );
}

// ColorBrewer 5-class Blues, dark to light: exact edges darkest, then wrong edges by distance.
export const PATH_COLORS = ["#08519c", "#3182bd", "#6baed6", "#bdd7e7", "#eff3ff"];
export const DIRECTION_COLORS = ["#1f2a33", WARN, "#9aa3ab", "#e6c9a8", "#f1f3f5"];
