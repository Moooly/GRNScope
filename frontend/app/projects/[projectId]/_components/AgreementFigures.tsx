"use client";

import { FIG_BLUES, FIG_CATEGORICAL, interpolateRamp, rampText } from "./figureTheme";
import { FigureSvg } from "./FigureReveal";

/**
 * Method-agreement figures drawn as journal figures (Comparison tab):
 *  - AgreementHeatmap: symmetric pairwise similarity matrix
 *  - UpSetPlot: UpSetR default styling (gray23 marks, gray88 row shading,
 *    set sizes pointing left), optionally grouped by number of methods
 *    ("aggregate by degree", Lex et al. 2014).
 *  - EulerDiagram: area-proportional circles for 2–3 methods (eulerr style),
 *    counts and share of all edges in every region.
 * All three are plain SVG so the PNG/SVG downloads are exactly what is shown.
 */

import { useId, useMemo, type KeyboardEvent, type Ref } from "react";
import { useContainerWidth } from "./InsightPrimitives";

export type AgreementIntersection = { key: string; members: string[]; edges: string[] };

const FONT = "Arial, Helvetica, sans-serif";
const INK = "#1a1a1a";
const MUTED = "#6b7580";
const UPSET_INK = "#3b3b3b"; // UpSetR default ("gray23")
const UPSET_ABSENT = "#dcdcdc";
const UPSET_SHADE = "#f3f3f3"; // gray88 at the UpSetR shade alpha, on white
const SELECT = "#1b75a6";

/* ------------------------------------------------------------------ */
/* Clustering                                                          */
/* ------------------------------------------------------------------ */

export type ClusterNode = { members: string[]; height: number; left?: ClusterNode; right?: ClusterNode };

/** Average-linkage hierarchical clustering on distance = 1 − similarity. */
export function clusterMethods(ids: string[], similarity: (a: string, b: string) => number): ClusterNode | null {
  if (!ids.length) return null;
  let nodes: ClusterNode[] = ids.map((id) => ({ members: [id], height: 0 }));
  const distance = (a: ClusterNode, b: ClusterNode) => {
    let sum = 0;
    for (const i of a.members) for (const j of b.members) sum += 1 - similarity(i, j);
    return sum / (a.members.length * b.members.length);
  };
  while (nodes.length > 1) {
    let best: [number, number] = [0, 1];
    let bestDistance = Infinity;
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const d = distance(nodes[i], nodes[j]);
        if (d < bestDistance) {
          bestDistance = d;
          best = [i, j];
        }
      }
    }
    const [i, j] = best;
    const merged: ClusterNode = {
      members: [...nodes[i].members, ...nodes[j].members],
      height: Math.max(bestDistance, nodes[i].height, nodes[j].height),
      left: nodes[i],
      right: nodes[j],
    };
    nodes = nodes.filter((_, index) => index !== i && index !== j);
    nodes.push(merged);
  }
  return nodes[0];
}

/* ------------------------------------------------------------------ */
/* Heatmap                                                             */
/* ------------------------------------------------------------------ */

function blues(t: number) {
  return interpolateRamp(FIG_BLUES, t);
}

/** Height is proportional to the actual average-linkage merge distance.
 * Leaf order comes from the same tree as the two heatmaps. */
function MethodTree({ tree, cell, left }: { tree: ClusterNode; cell: number; left: number }) {
  const branches: React.ReactNode[] = [];
  const baseline = 61;
  let leaf = 0;
  function visit(node: ClusterNode): { x: number; y: number } {
    if (!node.left || !node.right) return { x: left + (++leaf - 0.5) * cell, y: baseline };
    const a = visit(node.left);
    const b = visit(node.right);
    const y = baseline - 48 * node.height / (tree.height || 1);
    branches.push(
      <path key={branches.length} d={`M${a.x} ${a.y}V${y}H${b.x}V${b.y}`} fill="none" stroke="#374957" strokeWidth="1.25">
        <title>{`${node.members.join(", ")} · merge distance ${node.height.toFixed(3)}`}</title>
      </path>,
    );
    return { x: (a.x + b.x) / 2, y };
  }
  visit(tree);
  return (
    <g fontSize="10.5" fill={MUTED}>
      {branches}
      <text x={left - 19} y="40" textAnchor="end">1 − score</text>
      {tree.height > 0 && <>
        <path d={`M${left - 10} 13h-4V61h4`} fill="none" stroke={MUTED} />
        <text x={left - 19} y="16" textAnchor="end">{Number(tree.height.toFixed(3))}</text>
        <text x={left - 19} y="64" textAnchor="end">0</text>
      </>}
    </g>
  );
}

/** Shared sizing and colour range for the agreement and regulator heatmaps. */
const HEATMAP_ROW_HEIGHT = 30;

function heatmapCellSize(methodCount: number) {
  return methodCount <= 5 ? 66 : methodCount <= 8 ? 58 : methodCount <= 12 ? 52 : 40;
}

function heatmapTone(value: number) {
  return 0.1 + 0.85 * value;
}

/** Distance from the top of the heatmap SVG to its first row of cells. */
function heatmapPlotTop(methods: string[]) {
  const longest = Math.max(0, ...methods.map((id) => id.length));
  return Math.min(120, 24 + longest * 6.2);
}

function chartButton(selected: boolean, label: string, activate: () => void) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    "aria-pressed": selected,
    onClick: activate,
    onKeyDown(event: KeyboardEvent<SVGGElement>) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    },
  };
}

/** Equal gutters center the actual cell grids, including when the summaries
 * differ between panels. Never shrink numbers below a readable cell width. */
export function agreementHeatmapLayout(methods: string[], labelWidth: number, available: number) {
  const longest = Math.max(0, ...methods.map(id => id.length));
  const gutter = Math.ceil(Math.max(120, longest * 8 + 20, labelWidth));
  const ideal = heatmapCellSize(methods.length);
  const fit = available ? Math.floor((available - gutter * 2) / Math.max(1, methods.length)) : ideal;
  const cell = Math.max(34, Math.min(ideal, fit));
  const plotSize = methods.length * cell;
  const top = heatmapPlotTop([...methods, "Median rank"]);
  return { cell, left: gutter, top, plotSize, width: 2 * gutter + plotSize };
}
type HeatmapLayout = ReturnType<typeof agreementHeatmapLayout>;

/** Distance from the top of the UpSet SVG to the top of its bar axis. */
function upsetPlotTop(byDegree: boolean) {
  return byDegree ? 46 : 26;
}

export function AgreementHeatmap({
  captionContext,
  tree,
  layout,
  methods,
  similarity,
  sizeOf,
  topK,
  metricLabel,
  showValues,
  selectedPair,
  onSelectPair,
  svgRef,
}: {
  captionContext?: string;
  layout: HeatmapLayout;
  tree?: ClusterNode | null;
  methods: string[];
  similarity: (a: string, b: string) => number;
  sizeOf: (id: string) => number;
  topK: number;
  metricLabel: string;
  showValues: boolean;
  /** The selected cell's row and column, in that order. */
  selectedPair: [string, string] | null;
  onSelectPair: (pair: [string, string] | null) => void;
  svgRef?: Ref<SVGSVGElement>;
}) {
  const order = methods;
  const gradientId = useId().replace(/:/g, "");
  const n = order.length;
  const { cell, left, plotSize, width: W } = layout;
  const top = layout.top + (tree ? 60 : 0);
  const H = top + n * HEATMAP_ROW_HEIGHT + 12;
  const rowH = HEATMAP_ROW_HEIGHT;
  const radius = 2;
  const legendHeight = Math.min(n * rowH, 160);
  const legendX = left + plotSize + 65;
  const legendY = top + (n * rowH - legendHeight) / 2;
  // What a short method does to a cell, for the hover text.
  const sizeNote = (a: string, b: string) => {
    const sa = sizeOf(a), sb = sizeOf(b);
    if (sa === sb) return "";
    const low = sa <= sb ? a : b, few = Math.min(sa, sb), many = Math.max(sa, sb);
    const ceiling = metricLabel === "Jaccard" && many > 0 ? `, so this value cannot exceed ${(few / many).toFixed(2)}` : "";
    return ` ${low} has only ${few} edge${few === 1 ? "" : "s"}${ceiling}.`;
  };

  // Colour spans the scores actually present (to the nearest 0.1), so that
  // methods which all agree fairly well can still be told apart.
  let minValue = 1, maxValue = -1;
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
    const v = similarity(order[i], order[j]);
    minValue = Math.min(minValue, v);
    maxValue = Math.max(maxValue, v);
  }
  const hi = Math.max(-0.9, Math.ceil(maxValue * 10 - 1e-9) / 10);
  const lo = Math.min(hi - 0.1, Math.floor(minValue * 10 + 1e-9) / 10);
  const scale = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));

  const valueText = (v: number) => v.toFixed(2);

  return (
    <FigureSvg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      style={{ display: "block", marginInline: "auto" }}
      fontFamily={FONT}
      role="group"
      data-figure-caption={`${captionContext ? captionContext + " · " : ""}${metricLabel} · Top ${topK} edges · ${n} methods · ${tree ? "Average linkage" : "Alphabetical order"} · Off-diagonal means`}
      aria-label={`Symmetric matrix of ${metricLabel} between methods' top ${topK} edges`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="0" y2="0">
          {[0, 0.25, 0.5, 0.75, 1].map((value) => (
            <stop key={value} offset={value} stopColor={blues(heatmapTone(value))} />
          ))}
        </linearGradient>
      </defs>
      {tree && <MethodTree tree={tree} cell={cell} left={left} />}
      <text x={left - 8} y={top - 10} textAnchor="end" fontSize="11.5" fontWeight="700" fill={INK}>{metricLabel}</text>
      <text x={left + plotSize + 27} y={top - 10} textAnchor="middle" fontSize="11" fontWeight="700" fill={INK}>Mean</text>
      {order.map((id, index) => {
        const y = top + index * rowH;
        const rowSelected = selectedPair?.[0] === id;
        const columnSelected = selectedPair?.[1] === id;
        return (
          <g key={id}>
            <text x={left + plotSize + 27} y={y + rowH / 2 + 4} fontSize="11.5" textAnchor="middle" fill={INK}>
              <title>Mean agreement excluding the diagonal</title>
              {n > 1 ? (order.reduce((sum, other) => sum + (other === id ? 0 : similarity(id, other)), 0) / (n - 1)).toFixed(2) : "–"}
            </text>
            <text x={left - 8} y={y + rowH / 2 + 4} fontSize="12.5" textAnchor="end" fill={rowSelected ? SELECT : INK} fontWeight={rowSelected ? 700 : 400} data-export-fill={INK} data-export-weight="400">
              {id}
            </text>
            <text transform={`translate(${left + index * cell + cell / 2 + 4} ${top - 10}) rotate(-50)`} fontSize="12" fill={columnSelected ? SELECT : INK} fontWeight={columnSelected ? 700 : 400} data-export-fill={INK} data-export-weight="400">
              {id}
            </text>
          </g>
        );
      })}
      <g data-plot-enter="fade">
        {order.map((rowId, r) =>
          order.map((columnId, c) => {
            const x = left + c * cell;
            const y = top + r * rowH;
            if (rowId === columnId) {
              return (
                <g key={`self-${r}`} aria-label={`${rowId} compared with itself: ${metricLabel} 1.00`}>
                  <title>{`${rowId} compared with itself: ${metricLabel} 1.00.`}</title>
                  <rect x={x} y={y} width={cell} height={rowH} rx={radius} fill={hi < 1 ? "#374957" : blues(heatmapTone(1))} stroke="#ffffff" strokeWidth="1" />
                  {showValues && (
                    <text x={x + cell / 2} y={y + rowH / 2 + 4} fontSize="12" textAnchor="middle" fill="#ffffff">
                      1.00
                    </text>
                  )}
                </g>
              );
            }
            const pair: [string, string] = [rowId, columnId];
            const v = similarity(rowId, columnId);
            const selected =
              !!selectedPair &&
              selectedPair[0] === rowId && selectedPair[1] === columnId;
            const t = heatmapTone(scale(v));
            return (
              <g
                key={`${r}-${c}`}
                role="button"
                data-cell={r * n + c}
                tabIndex={n === 2 || selected || (!selectedPair && r === 0 && c === 1) ? 0 : -1}
                aria-label={`${rowId} and ${columnId}: ${metricLabel} ${v.toFixed(3)}. Inspect shared edges.`}
                aria-pressed={selected}
                style={{ cursor: "pointer" }}
                onClick={() => onSelectPair(selected ? null : pair)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectPair(selected ? null : pair);
                    return;
                  }
                  // One tab stop for the matrix. Arrow keys skip the diagonal.
                  const dr = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
                  const dc = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
                  if (!dr && !dc) return;
                  event.preventDefault();
                  const step = r + dr === c + dc ? 2 : 1;
                  const row = r + step * dr;
                  const col = c + step * dc;
                  if (row < 0 || col < 0 || row >= n || col >= n) return;
                  event.currentTarget.parentElement?.querySelector<SVGGElement>(`[data-cell="${row * n + col}"]`)?.focus();
                  onSelectPair([order[row], order[col]]);
                }}
              >
                <title>{`${rowId} vs ${columnId}: ${metricLabel} ${v.toFixed(3)}.${sizeNote(rowId, columnId)} Click to inspect shared edges.`}</title>
                <rect x={x} y={y} width={cell} height={rowH} rx={radius} fill={blues(t)} stroke="#ffffff" strokeWidth="1" />
                {showValues && (
                  <text x={x + cell / 2} y={y + rowH / 2 + 4} fontSize="12" textAnchor="middle" fill={rampText(FIG_BLUES, t)} pointerEvents="none">
                    {valueText(v)}
                  </text>
                )}
                {selected ? (
                  <>
                    <rect x={x + 1.5} y={y + 1.5} width={cell - 3} height={rowH - 3} rx={radius} fill="none" stroke="#111111" strokeWidth="3" pointerEvents="none" data-ui="" />
                    <rect x={x + 3.5} y={y + 3.5} width={cell - 7} height={rowH - 7} rx="1" fill="none" stroke="#ffffff" strokeWidth="1.2" pointerEvents="none" data-ui="" />
                  </>
                ) : (
                  <rect x={x + 1} y={y + 1} width={cell - 2} height={rowH - 2} className="grn-chart-highlight" rx={radius} fill="none" stroke="#111111" strokeWidth="1.2" pointerEvents="none" data-ui="" />
                )}
              </g>
            );
          }),
        )}
      </g>
      <g aria-label={`${metricLabel} color scale: ${lo.toFixed(1)} at the bottom to ${hi.toFixed(1)} at the top`}>
        <rect x={legendX} y={legendY} width="10" height={legendHeight} fill={`url(#${gradientId})`} />
        {legendHeight >= 80 && <text x={legendX + 15} y={legendY + legendHeight / 2 + 4} fontSize="11" fill={MUTED}>{Number(((lo + hi) / 2).toFixed(2))}</text>}
        <text x={legendX + 15} y={legendY + 4} fontSize="11" fill={MUTED}>{hi.toFixed(1)}</text>
        <text x={legendX + 15} y={legendY + legendHeight} fontSize="11" fill={MUTED}>{lo.toFixed(1)}</text>

      </g>
    </FigureSvg>
  );
}

/* ------------------------------------------------------------------ */
/* UpSet                                                               */
/* ------------------------------------------------------------------ */

export function UpSetPlot({
  captionContext,
  methodOrder,
  intersections,
  visibleCount,
  byDegree,
  selectedKey,
  onSelect,
  svgRef,
}: {
  captionContext?: string;
  methodOrder: string[];
  intersections: AgreementIntersection[];
  visibleCount: number;
  byDegree: boolean;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  svgRef?: Ref<SVGSVGElement>;
}) {
  // Columns widen to fill the available width (text size stays fixed).
  const [boxWidth, measure] = useContainerWidth();
  const shown = useMemo(() => {
    const top = intersections.slice(0, visibleCount);
    return byDegree
      ? [...top].sort((a, b) => a.members.length - b.members.length || b.edges.length - a.edges.length)
      : top;
  }, [intersections, visibleCount, byDegree]);
  const setSize = new Map(methodOrder.map((id) => [id, 0]));
  intersections.forEach((item) => item.members.forEach((id) => setSize.set(id, (setSize.get(id) ?? 0) + item.edges.length)));

  const n = methodOrder.length;
  const k = shown.length;
  const rowH = 26, setW = 120, nameW = 124, barH = 210;
  const top = upsetPlotTop(byDegree);
  const gx = setW + nameW + 16;
  const col = Math.max(30, Math.min(56, ((boxWidth || 700) - gx - 20) / Math.max(k, 4)));
  const W = gx + Math.max(k, 4) * col + 20;
  const gy = top + barH + 12;
  const H = gy + n * rowH + 34;
  const maxCount = Math.max(1, ...shown.map((item) => item.edges.length));
  const niceMax = (() => {
    const step = maxCount <= 10 ? 2 : maxCount <= 30 ? 5 : maxCount <= 60 ? 10 : maxCount <= 150 ? 25 : maxCount <= 300 ? 50 : 100;
    return { max: Math.ceil(maxCount / step) * step, step };
  })();
  const barY = (v: number) => top + barH - (v / niceMax.max) * barH;
  const maxSet = Math.max(1, ...methodOrder.map((id) => setSize.get(id) ?? 0));
  const inSelected = new Set(intersections.find((item) => item.key === selectedKey)?.members ?? []);
  const setX = (v: number) => (v / maxSet) * (setW - 40);

  // Degree blocks for the grouped order.
  const blocks: { degree: number; start: number; end: number }[] = [];
  if (byDegree) {
    shown.forEach((item, index) => {
      const last = blocks[blocks.length - 1];
      if (last && last.degree === item.members.length) last.end = index;
      else blocks.push({ degree: item.members.length, start: index, end: index });
    });
  }

  return (
    <div ref={measure} className="min-w-0">
    <FigureSvg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      style={{ display: "block", marginInline: "auto" }}
      fontFamily={FONT}
      role="group"
      data-figure-caption={`${captionContext ? captionContext + " · " : ""}Exact intersections · ${methodOrder.length} methods · ${k} of ${intersections.length} groups displayed`}
      aria-label="UpSet plot of edges shared between methods"
    >
      <rect x="0" y="0" width={W} height={H} fill="#ffffff" />
      {methodOrder.map((id, r) => (r % 2 === 0 ? <rect key={id} x={setW} y={gy + r * rowH} width={W - setW - 8} height={rowH} fill={UPSET_SHADE} /> : null))}
      <g transform="translate(8 36)" fill={INK}>
        <text fontSize="12" fontWeight="700">Exact intersections</text>
        <text y="21" fontSize="11.5">{`${methodOrder.length} methods`}</text>
        <text y="39" fontSize="11.5">{`${intersections.reduce((n, item) => n + item.edges.length, 0).toLocaleString()} distinct edges`}</text>
        <text y="57" fontSize="11.5">{`${shown.reduce((n, item) => n + item.edges.length, 0).toLocaleString()} in shown groups`}</text>
      </g>
      {/* y axis */}
      <line x1={gx - 6} x2={gx - 6} y1={top} y2={top + barH} stroke={INK} strokeWidth="0.8" />
      {Array.from({ length: niceMax.max / niceMax.step + 1 }, (_, i) => i * niceMax.step).map((t) => (
        <g key={t}>
          <line x1={gx - 10} x2={gx - 6} y1={barY(t)} y2={barY(t)} stroke={INK} strokeWidth="0.8" />
          <text x={gx - 13} y={barY(t) + 3.5} fontSize="10" textAnchor="end" fill={INK}>{t}</text>
        </g>
      ))}
      <text transform={`translate(${gx - 44} ${top + barH / 2}) rotate(-90)`} fontSize="10.5" textAnchor="middle" fill={INK}>Intersection size</text>
      <line x1={gx - 6} x2={gx + k * col} y1={top + barH} y2={top + barH} stroke={INK} strokeWidth="0.8" />
      {blocks.map((block, i) => {
        const x1 = gx + block.start * col + 3;
        const x2 = gx + (block.end + 1) * col - 3;
        const wide = block.end > block.start;
        return (
          <g key={block.degree}>
            <line x1={x1} x2={x2} y1={top - 14} y2={top - 14} stroke={MUTED} strokeWidth="0.8" />
            <text x={(x1 + x2) / 2} y={top - 19} fontSize="9.5" textAnchor="middle" fill={MUTED}>
              {wide ? `${block.degree} method${block.degree > 1 ? "s" : ""}` : block.degree}
            </text>
            {i < blocks.length - 1 && <line x1={x2 + 3} x2={x2 + 3} y1={top - 8} y2={gy + n * rowH} stroke="#e1e5e9" strokeWidth="1" />}
          </g>
        );
      })}
      {byDegree && <text x={gx - 10} y={top - 19} fontSize="9.5" textAnchor="end" fill={MUTED}>Methods</text>}
      {shown.map((item, c) => {
        const cx = gx + c * col + col / 2;
        const count = item.edges.length;
        const rows = methodOrder.map((id, r) => (item.members.includes(id) ? r : -1)).filter((r) => r >= 0);
        const label = item.members.length === 1 ? `${item.members[0]} only` : item.members.join(" + ");
        const isSel = item.key === selectedKey;
        return (
          <g
            key={item.key}
            style={{ cursor: "pointer" }}
            {...chartButton(isSel, `${label}, ${count} edges`, () => onSelect(isSel ? null : item.key))}
          >
            <title>{`${label}: ${count} edge${count === 1 ? "" : "s"} (${item.members.length} method${item.members.length === 1 ? "" : "s"}). Click to list them.`}</title>
            <rect className={isSel ? undefined : "grn-chart-highlight"} x={gx + c * col + 2} y={top} width={col - 4} height={gy + n * rowH - top} fill={SELECT} fillOpacity={isSel ? 0.09 : 0.05} data-ui="" />
            <rect x={gx + c * col} y={top} width={col} height={gy + n * rowH - top} fill="transparent" />
            <rect data-plot-enter="up" x={cx - Math.min(12, col * 0.32)} y={barY(count)} width={Math.min(24, col * 0.64)} height={top + barH - barY(count)} fill={isSel ? SELECT : UPSET_INK} data-export-fill={UPSET_INK} />
            <text x={cx} y={barY(count) - 4} fontSize="10.5" textAnchor="middle" fill={isSel ? SELECT : INK} fontWeight={isSel ? 700 : 400} data-export-fill={INK} data-export-weight="400">{count}</text>
            {rows.length > 1 && (
              <line x1={cx} x2={cx} y1={gy + rows[0] * rowH + rowH / 2} y2={gy + rows[rows.length - 1] * rowH + rowH / 2} stroke={isSel ? SELECT : UPSET_INK} strokeWidth="1.8" data-export-stroke={UPSET_INK} />
            )}
            {methodOrder.map((id, r) => (
              <circle key={id} cx={cx} cy={gy + r * rowH + rowH / 2} r="5.4" fill={item.members.includes(id) ? (isSel ? SELECT : UPSET_INK) : UPSET_ABSENT} data-export-fill={item.members.includes(id) ? UPSET_INK : UPSET_ABSENT} />
            ))}
          </g>
        );
      })}
      {methodOrder.map((id, r) => {
        const y = gy + r * rowH;
        const size = setSize.get(id) ?? 0;
        return (
          <g key={id}>
            <text x={setW + nameW} y={y + rowH / 2 + 4} fontSize="12" textAnchor="end" fill={inSelected.has(id) ? SELECT : INK} fontWeight={inSelected.has(id) ? 700 : 400} data-export-fill={INK} data-export-weight="400">{id}</text>
            <rect data-plot-enter="left" x={setW - 8 - setX(size)} y={y + 5} width={setX(size)} height={rowH - 10} fill={UPSET_INK}>
              <title>{`${id}: ${size} edges`}</title>
            </rect>
            <text x={setW - 12 - setX(size)} y={y + rowH / 2 + 3.5} fontSize="9.5" textAnchor="end" fill={INK}>{size}</text>
          </g>
        );
      })}
      <text x={setW - 8} y={gy + n * rowH + 18} fontSize="10" textAnchor="end" fill={INK}>Set size</text>
      <text x={gx} y={gy + n * rowH + 18} fontSize="10" fill={MUTED}>
        {`Top ${k} of ${intersections.length} intersections`}
      </text>
    </FigureSvg>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Euler (area-proportional Venn) for 2–3 methods                     */
/* ------------------------------------------------------------------ */

function lensArea(r1: number, r2: number, d: number) {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const a = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1));
  const b = r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2));
  const c = 0.5 * Math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
  return a + b - c;
}
function distanceForOverlap(r1: number, r2: number, target: number) {
  let lo = Math.abs(r1 - r2);
  let hi = r1 + r2;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (lensArea(r1, r2, mid) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function EulerDiagram({
  captionContext,
  methods,
  intersections,
  selectedKey,
  onSelect,
  svgRef,
}: {
  captionContext?: string;
  methods: string[];
  intersections: AgreementIntersection[];
  /** The selected region (an intersection key) and what a click on a region does. */
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  svgRef?: Ref<SVGSVGElement>;
}) {
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const m = methods.length;
  const regionCount = new Map<string, number>();
  const regionKey = new Map<string, string>();
  intersections.forEach((item) => {
    const code = methods.map((id) => (item.members.includes(id) ? "1" : "0")).join("");
    regionCount.set(code, (regionCount.get(code) ?? 0) + item.edges.length);
    if (!regionKey.has(code)) regionKey.set(code, item.key);
  });
  const selectedCode = [...regionKey].find(([, key]) => key === selectedKey)?.[0] ?? null;
  const union = [...regionCount.values()].reduce((a, b) => a + b, 0);
  const sizeOf = (i: number) => [...regionCount].filter(([code]) => code[i] === "1").reduce((s, [, v]) => s + v, 0);
  const pairOf = (i: number, j: number) => [...regionCount].filter(([code]) => code[i] === "1" && code[j] === "1").reduce((s, [, v]) => s + v, 0);
  const sizes = methods.map((_, i) => sizeOf(i));
  const maxSize = Math.max(1, ...sizes);
  const unit = 130 / Math.sqrt(maxSize);
  const radius = sizes.map((s) => Math.max(18, Math.sqrt(s) * unit));
  const areaOf = (count: number) => count * unit * unit * Math.PI;

  let centres: [number, number][];
  if (m === 2) {
    const d = distanceForOverlap(radius[0], radius[1], areaOf(pairOf(0, 1)));
    centres = [[0, 0], [Math.max(d, 1), 0]];
  } else {
    const d01 = distanceForOverlap(radius[0], radius[1], areaOf(pairOf(0, 1)));
    const d02 = distanceForOverlap(radius[0], radius[2], areaOf(pairOf(0, 2)));
    const d12 = distanceForOverlap(radius[1], radius[2], areaOf(pairOf(1, 2)));
    const base = Math.max(d01, 1);
    const x = (d02 * d02 - d12 * d12 + base * base) / (2 * base);
    const y = Math.sqrt(Math.max(0, d02 * d02 - x * x));
    centres = [[0, 0], [base, 0], [x, y]];
  }
  const minX = Math.min(...centres.map(([x], i) => x - radius[i]));
  const maxX = Math.max(...centres.map(([x], i) => x + radius[i]));
  const minY = Math.min(...centres.map(([, y], i) => y - radius[i]));
  const maxY = Math.max(...centres.map(([, y], i) => y + radius[i]));
  const pad = 52;
  const W = Math.max(520, maxX - minX + 2 * pad + 160);
  const H = maxY - minY + 2 * pad;
  const ox = (W - (maxX - minX)) / 2 - minX;
  const oy = pad - minY;
  const P = centres.map(([x, y]) => [x + ox, y + oy] as [number, number]);

  // Label each region at the centroid of grid samples that fall inside it.
  const centroids = new Map<string, [number, number, number]>();
  for (let x = 0; x < W; x += 3) {
    for (let y = 0; y < H; y += 3) {
      const code = P.map(([cx, cy], i) => ((x - cx) ** 2 + (y - cy) ** 2 <= radius[i] ** 2 ? "1" : "0")).join("");
      if (!code.includes("1")) continue;
      const acc = centroids.get(code) ?? [0, 0, 0];
      centroids.set(code, [acc[0] + x, acc[1] + y, acc[2] + 1]);
    }
  }
  const allCode = "1".repeat(m);
  const labelAnchor: [number, number, "start" | "end" | "middle"][] =
    m === 2 ? [[-1, -1, "end"], [1, -1, "start"]] : [[-1, -1, "end"], [1, -1, "start"], [0, 1, "middle"]];

  return (
    <FigureSvg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      style={{ display: "block", maxWidth: "100%", height: "auto", margin: "0 auto" }}
      fontFamily={FONT}
      role="img"
      data-figure-caption={`${captionContext ? captionContext + " · " : ""}${union} distinct edges · Region percentages use the union of all ${methods.length} methods`}
      aria-label={`Area-proportional Euler diagram of ${methods.join(", ")}`}
      onClick={onSelect ? (event) => {
        // The region under the pointer is the set of circles that contain it.
        const box = event.currentTarget.getBoundingClientRect();
        const px = ((event.clientX - box.left) / Math.max(1, box.width)) * W;
        const py = ((event.clientY - box.top) / Math.max(1, box.height)) * H;
        const code = P.map(([cx, cy], i) => ((px - cx) ** 2 + (py - cy) ** 2 <= radius[i] ** 2 ? "1" : "0")).join("");
        const key = regionKey.get(code);
        if (key && regionCount.get(code)) onSelect(key);
      } : undefined}
    >
      <rect x="0" y="0" width={W} height={H} fill="#ffffff" />
      {/* Selected region: inside its own circles, outside the others. Screen only. */}
      {selectedCode && (
        <g data-ui="" pointerEvents="none">
          <defs>
            {P.map(([x, y], i) => <clipPath key={i} id={`${clipId}-c${i}`}><circle cx={x} cy={y} r={radius[i]} /></clipPath>)}
            <mask id={`${clipId}-out`}>
              <rect x="0" y="0" width={W} height={H} fill="#ffffff" />
              {P.map(([x, y], i) => selectedCode[i] === "0" ? <circle key={i} cx={x} cy={y} r={radius[i]} fill="#000000" /> : null)}
            </mask>
          </defs>
          {P.map((_, i) => i).filter((i) => selectedCode[i] === "1").reduce<React.ReactNode>(
            (inner, i) => <g clipPath={`url(#${clipId}-c${i})`}>{inner}</g>,
            <rect x="0" y="0" width={W} height={H} fill={SELECT} fillOpacity="0.22" mask={`url(#${clipId}-out)`} />,
          )}
        </g>
      )}
      {P.map(([x, y], i) => <circle data-plot-enter="pop" key={methods[i]} cx={x} cy={y} r={radius[i]} fill={FIG_CATEGORICAL[i]} fillOpacity=".12" stroke={FIG_CATEGORICAL[i]} strokeWidth="1.2" style={onSelect ? { cursor: "pointer" } : undefined} />)}
      {[...regionCount].map(([code, count]) => {
        const c = centroids.get(code);
        if (!c || !count) return null;
        const x = c[0] / c[2];
        const y = c[1] / c[2];
        const names = methods.filter((_, i) => code[i] === "1");
        const core = code === allCode && m > 1;
        return (
          <g key={code}>
            <title>{`${count} edges in ${names.join(" ∩ ")}${names.length === 1 ? " only" : ""}${onSelect ? ". Click to see them." : ""}`}</title>
            <text x={x} y={y} fontSize={core ? 16 : 13.5} fontWeight={core ? 700 : 500} textAnchor="middle" fill={code === selectedCode ? SELECT : INK} data-export-fill={INK} style={onSelect ? { cursor: "pointer" } : undefined} stroke="#ffffff" strokeWidth="3" paintOrder="stroke">{count}</text>
            <text x={x} y={y + 13} fontSize="9.5" textAnchor="middle" fill={MUTED} stroke="#ffffff" strokeWidth="3" paintOrder="stroke">{`${Math.round((count / Math.max(1, union)) * 100)}%`}</text>
          </g>
        );
      })}
      {P.map(([x, y], i) => {
        const [sx, sy, anchor] = labelAnchor[i];
        const lx = x + sx * radius[i] * 0.72;
        const ly = sy < 0 ? y - radius[i] * 0.72 - 12 : y + radius[i] + 22;
        return (
          <text key={methods[i]} x={lx} y={ly} fontSize="12.5" fontWeight="700" textAnchor={anchor} fill={INK}>
            {methods[i]}
            <tspan fontWeight="400" fill={MUTED} fontSize="10.5" dx="5">{`${sizes[i]} edges`}</tspan>
          </text>
        );
      })}
    </FigureSvg>
  );
}

/* ------------------------------------------------------------------ */
/* Key regulators across methods                                       */
/* ------------------------------------------------------------------ */

export type RegulatorRow = {
  gene: string;
  /** Rank per method (1 = most links), null when the gene has no edge there. */
  ranks: (number | null)[];
  /** Targets (directed) or connections (undirected) per method. */
  links: number[];
  median: number;
  rankedBy: number;
};

type RankableEdge = { source: string; target: string; rank: number; confidence: number };

/**
 * Ranks genes as regulators in each method's top-K edges: out-degree for
 * directed methods, degree for undirected ones (competition ranking, ties
 * share a rank). Genes are ordered by median rank across methods, a gene
 * missing from a method counting as ranked just after that method's last one.
 */
export function rankRegulators(
  methods: string[],
  // In ascending rank order, breaking ties by descending confidence.
  rowsOf: (id: string) => RankableEdge[],
  directedOf: (id: string) => boolean,
  topK: number,
  limit = 15,
): RegulatorRow[] {
  const perMethod = methods.map((id) => {
    const directed = directedOf(id);
    const seen = new Set<string>();
    const counts = new Map<string, number>();
    for (const edge of rowsOf(id)) {
      if (seen.size >= topK) break;
      if (edge.source === edge.target) continue;
      const key = directed ? `${edge.source}\u0000${edge.target}` : [edge.source, edge.target].sort().join("\u0000");
      if (seen.has(key)) continue;
      seen.add(key);
      counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
      if (!directed) counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
    }
    // Equal counts share the first position of the tie (1, 1, 3).
    const values = [...counts.values()].sort((a, b) => b - a);
    const positions = new Map<number, number>();
    values.forEach((value, index) => {
      if (!positions.has(value)) positions.set(value, index + 1);
    });
    const rank = new Map([...counts].map(([gene, count]) => [gene, positions.get(count)!]));
    const unranked = values.length ? positions.get(values[values.length - 1])! + 1 : 1;
    return { counts, rank, unranked };
  });
  const genes = new Set(perMethod.flatMap((method) => [...method.counts.keys()]));
  const rows = [...genes].map((gene) => {
    const ranks = perMethod.map((method) => method.rank.get(gene) ?? null);
    const filled = perMethod.map((method, index) => ranks[index] ?? method.unranked).sort((a, b) => a - b);
    const mid = Math.floor(filled.length / 2);
    const median = filled.length % 2 ? filled[mid] : (filled[mid - 1] + filled[mid]) / 2;
    return {
      gene,
      ranks,
      links: perMethod.map((method) => method.counts.get(gene) ?? 0),
      median,
      rankedBy: ranks.filter((rank) => rank !== null).length,
    };
  });
  rows.sort((a, b) => a.median - b.median || b.rankedBy - a.rankedBy || a.gene.localeCompare(b.gene));
  return rows.slice(0, limit);
}

export function formatRank(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function regulatorLabelWidth(rows: { gene: string }[]) {
  const longest = Math.max(4, ...rows.map((row) => row.gene.length));
  return Math.min(170, 18 + longest * 7.6);
}

export function RegulatorHeatmap({
  captionContext,
  tree,
  methods,
  directed,
  rows,
  topK,
  layout,
  selectedGene,
  onSelect,
  svgRef,
}: {
  captionContext?: string;
  methods: string[];
  directed: boolean[];
  rows: RegulatorRow[];
  topK: number;
  layout: HeatmapLayout;
  tree?: ClusterNode | null;
  selectedGene: string | null;
  onSelect: (gene: string | null) => void;
  svgRef?: Ref<SVGSVGElement>;
}) {
  const n = methods.length;
  const { cell, left, width: W } = layout;
  const top = layout.top + (tree ? 60 : 0);
  const rowH = HEATMAP_ROW_HEIGHT;
  const medX = left + n * cell + 12;
  const medW = 44;
  const H = top + rows.length * rowH + 12;
  const shown = rows.flatMap((row) => row.ranks.filter((rank): rank is number => rank !== null));
  const maxRank = Math.max(8, ...shown);
  const tone = (rank: number) => heatmapTone(1 - (rank - 1) / (maxRank - 1));

  return (
    <FigureSvg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      style={{ display: "block", marginInline: "auto" }}
      fontFamily={FONT}
      role="group"
      data-figure-caption={`${captionContext ? captionContext + " · " : ""}Regulator ranks · Top ${topK} edges · Coverage counts methods ranking each gene (n = ${n})`}
      aria-label={`Regulator rank in each method's top ${topK} edges`}
    >
      <rect x="0" y="0" width={W} height={H} fill="#ffffff" />
      {tree && <MethodTree tree={tree} cell={cell} left={left} />}
      <text x={left - 8} y={top - 10} textAnchor="end" fontSize="11.5" fontWeight="700" fill={INK}>Regulator</text>
      <text x={medX + 78} y={top - 10} fontSize="11" textAnchor="middle" fontWeight="700" fill={INK}>Coverage</text>
      {methods.map((id, index) => (
        <text key={id} transform={`translate(${left + index * cell + cell / 2 + 4} ${top - 10}) rotate(-50)`} fontSize="12" fill={INK}>
          {id}
        </text>
      ))}
      <text x={medX + medW / 2} y={top - 10} textAnchor="middle" fontSize="12" fontWeight="700" fill={INK}>
        Median
      </text>
      <g data-plot-enter="fade">
        {rows.map((row, r) => {
          const y = top + r * rowH;
          const on = row.gene === selectedGene;
          return (
            <g
              key={row.gene}
              style={{ cursor: "pointer" }}
              {...chartButton(on, `${row.gene}, median rank ${formatRank(row.median)}`, () => onSelect(on ? null : row.gene))}
            >
              <rect x="0" y={y} width={W} height={rowH} fill="transparent" />
              <text x={left - 8} y={y + rowH / 2 + 4} fontSize="12.5" fontStyle="italic" textAnchor="end" fill={on ? SELECT : INK} fontWeight={on ? 700 : 400} data-export-fill={INK} data-export-weight="400">
                {row.gene}
              </text>
              {methods.map((method, c) => {
                const rank = row.ranks[c];
                const x = left + c * cell;
                const unit = directed[c] ? "targets" : "connections";
                if (rank === null) {
                  return (
                    <g key={method}>
                      <title>{`${row.gene}: no edge in ${method}'s top ${topK}`}</title>
                      <rect x={x} y={y} width={cell} height={rowH} fill="#ffffff" stroke="#ffffff" strokeWidth="1" />
                      <rect x={x + 1} y={y + 1} width={cell - 2} height={rowH - 2} fill="none" stroke="#e8ecf0" strokeWidth="1" />
                    </g>
                  );
                }
                const t = tone(rank);
                return (
                  <g key={method}>
                    <title>{`${row.gene} in ${method}: rank ${rank} (${row.links[c]} ${unit} in top ${topK})`}</title>
                    <rect x={x} y={y} width={cell} height={rowH} fill={blues(t)} stroke="#ffffff" strokeWidth="1" />
                    <text x={x + cell / 2} y={y + rowH / 2 + 4} fontSize="12" textAnchor="middle" fill={rampText(FIG_BLUES, t)} pointerEvents="none">
                      {rank}
                    </text>
                  </g>
                );
              })}
              <text x={medX + medW / 2} y={y + rowH / 2 + 4} fontSize="12" fontWeight="700" textAnchor="middle" fill={INK}>
                {formatRank(row.median)}
              </text>
              <g transform={`translate(${medX + 51} ${y + rowH / 2})`}>
                <title>{`Ranked by ${row.rankedBy} of ${n} methods`}</title>
                <rect y="-4" width="32" height="8" fill="#e4ebef" />
                <rect y="-4" width={32 * row.rankedBy / Math.max(1, n)} height="8" fill="#147d79" />
                <text x="50" y="4" textAnchor="end" fontSize="11" fill={INK}>{row.rankedBy}</text>
              </g>
              {on ? (
                <>
                  <rect x={left + 1.5} y={y + 1.5} width={n * cell - 3} height={rowH - 3} fill="none" stroke="#111111" strokeWidth="3" pointerEvents="none" data-ui="" />
                  <rect x={left + 3.5} y={y + 3.5} width={n * cell - 7} height={rowH - 7} fill="none" stroke="#ffffff" strokeWidth="1.2" pointerEvents="none" data-ui="" />
                </>
              ) : (
                <rect className="grn-chart-highlight" x={left + 1} y={y + 1} width={n * cell - 2} height={rowH - 2} fill="none" stroke="#111111" strokeWidth="1.2" pointerEvents="none" data-ui="" />
              )}
            </g>
          );
        })}
        <line x1={medX - 6} x2={medX - 6} y1={top} y2={top + rows.length * rowH} stroke="#d5dbe1" strokeWidth="1" />
      </g>
    </FigureSvg>
  );
}

/* ------------------------------------------------------------------ */
/* Detail panel (right of the figure)                                  */
/* ------------------------------------------------------------------ */

export type DetailRow = { edge: string; ranks: (number | null)[]; extra?: { text: string; warn?: boolean; title?: string } };
export const DETAIL_ROW_LIMIT = 60;
export type DetailGroup = { key: string; label: string; rows: DetailRow[]; total?: number };

/**
 * The inspection panel beside a figure: a compact summary (key figures and a
 * proportion bar), then the edges behind the selection as a small ranked
 * table, the way a supplementary table would list them.
 */
export function AgreementDetailPanel({
  eyebrow,
  title,
  subtitle,
  stats,
  proportion,
  groups,
  activeGroup,
  onGroupChange,
  rankHeaders,
  onDownload,
  onReset,
  resetLabel,
  selectionKey,
  secondaryStats,
  extraHeader,
  firstHeader = "Edge",
  monoFirst = true,
  footnote,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  stats: { label: string; value: string }[];
  proportion?: { label: string; count: number; tone: "left" | "core" | "right" }[];
  groups: DetailGroup[];
  activeGroup: string;
  onGroupChange: (key: string) => void;
  rankHeaders: string[];
  onDownload?: () => void;
  onReset?: () => void;
  resetLabel?: string;
  /** Changes whenever the selection does, to replay the short fade. */
  selectionKey?: string;
  /** Smaller figures under the key stats, each with a one-line explanation. */
  secondaryStats?: { label: string; value: string; note: string }[];
  /** Adds a narrow column after the edge (e.g. "Sign"), filled from each row's `extra`. */
  extraHeader?: string;
  firstHeader?: string;
  monoFirst?: boolean;
  footnote?: string;
}) {
  const group = groups.find((item) => item.key === activeGroup) ?? groups[0];
  const limit = DETAIL_ROW_LIMIT;
  const rowCount = group?.total ?? group?.rows.length ?? 0;
  const total = proportion?.reduce((sum, part) => sum + part.count, 0) ?? 0;
  const toneClass = { left: "bg-slate-400", core: "bg-slate-800", right: "bg-slate-300" } as const;
  return (
    <div className="relative min-w-0 min-[1152px]:min-h-[580px]">
    <aside
      key={selectionKey}
      className="agreement-detail @container flex min-w-0 flex-col overflow-auto rounded-xl border border-slate-200 bg-white min-[1152px]:absolute min-[1152px]:inset-0"
      aria-label={`${title} details`}
      aria-live="polite"
    >
      <div className="shrink-0 border-b border-slate-100 px-5 pb-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-brand">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
            {eyebrow}
          </p>
          {onReset ? (
            <button type="button" onClick={onReset} className="text-xs font-semibold text-slate-500 transition hover:text-brand">
              {resetLabel ?? "Reset"}
            </button>
          ) : null}
        </div>
        <h4 className="mt-1.5 text-lg font-extrabold leading-snug text-slate-950 wrap-anywhere text-balance">{title}</h4>
        {subtitle ? <p className="mt-1 text-xs text-slate-500">{subtitle}</p> : null}

        <dl className="mt-4 grid divide-x divide-slate-100" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
          {stats.map((stat, index) => (
            <div key={stat.label} className={`row-span-2 grid grid-rows-subgrid ${index === 0 ? "pr-2" : "px-2"}`}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 wrap-anywhere" title={stat.label}>{stat.label}</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{stat.value}</dd>
            </div>
          ))}
        </dl>

        {proportion && total > 0 ? (
          <div className="mt-4">
            <div className="flex h-2 w-full overflow-hidden rounded-sm bg-slate-100" role="img" aria-label={proportion.map((part) => `${part.label}: ${part.count}`).join(", ")}>
              {proportion.map((part) => (
                <span key={part.label} className={toneClass[part.tone]} style={{ width: `${(part.count / total) * 100}%` }} />
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              {proportion.map((part) => (
                <span key={part.label} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-[2px] ${toneClass[part.tone]}`} />
                  <span className="truncate">{part.label}</span>
                  <span className="font-semibold tabular-nums text-slate-700">{part.count}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {secondaryStats?.length ? (
          <dl className="mt-4 grid gap-x-3 border-t border-dashed border-slate-200 pt-3" style={{ gridTemplateColumns: `repeat(${secondaryStats.length}, minmax(0, 1fr))` }}>
            {secondaryStats.map((stat, index) => (
              <div key={stat.label} className={`row-span-3 grid grid-rows-subgrid ${index === 0 ? "pr-3" : "border-l border-slate-100 pl-3"}`}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 wrap-anywhere" title={stat.label}>{stat.label}</dt>
                <dd className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{stat.value}</dd>
                <p className="mt-0.5 text-xs leading-4 text-slate-500">{stat.note}</p>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      {groups.length > 1 ? (
        <div className="flex shrink-0 justify-between gap-2 border-b border-slate-100 px-4" role="tablist" aria-label="Edge groups">
          {groups.map((item) => {
            const on = item.key === group?.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onGroupChange(item.key)}
                className={`-mb-px flex min-w-0 flex-col items-center justify-end gap-x-1 border-b-2 py-2 text-xs font-bold wrap-anywhere transition-colors @min-[400px]:flex-row @min-[400px]:items-end ${on ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"}`}
                title={item.label}
              >
                <span>{item.label}</span> <span className="font-semibold tabular-nums text-slate-500">{item.total ?? item.rows.length}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="max-h-[330px] min-h-24 overflow-auto overscroll-contain px-4 min-[1152px]:max-h-none min-[1152px]:flex-1">
        {group && group.rows.length ? (
          <table className="w-full table-fixed border-collapse text-dense" style={{ minWidth: 96 + rankHeaders.length * 76 + (extraHeader ? 48 : 0) }}>
            <colgroup>
              <col />
              {extraHeader ? <col style={{ width: "3rem" }} /> : null}
              {rankHeaders.map((header) => <col key={header} style={{ width: `${Math.max(56, Math.min(96, header.length * 8 + 6))}px` }} />)}
            </colgroup>
            <thead className="sticky top-0 bg-white">
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-2 text-left font-semibold">{firstHeader}</th>
                {extraHeader ? <th className="py-2 pl-2 text-center font-semibold">{extraHeader}</th> : null}
                {rankHeaders.map((header) => (
                  <th key={header} className="py-2 pl-1 text-right font-semibold tracking-normal wrap-anywhere" title={`${header} rank`}>{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.rows.slice(0, limit).map((row) => (
                <tr key={row.edge} className="border-t border-slate-100">
                  <td className={`truncate py-1.5 pr-2 text-slate-700 ${monoFirst ? "font-mono text-xs" : "font-semibold"}`} title={row.edge}>{row.edge}</td>
                  {extraHeader ? (
                    <td className={`whitespace-nowrap py-1.5 pl-2 text-center tabular-nums ${row.extra?.warn ? "font-bold text-amber-700" : "text-slate-500"}`} title={row.extra?.title}>{row.extra?.text ?? "–"}</td>
                  ) : null}
                  {row.ranks.map((rank, index) => (
                    <td key={index} className="py-1.5 pl-2 text-right tabular-nums text-slate-500">{rank ?? "–"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">No edges in this group.</p>
        )}
      </div>

      <div className="mt-auto flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        <span>
          {rowCount > limit
            ? `Showing ${limit} of ${rowCount.toLocaleString()} · ${footnote ?? "rank = position in each method's list"}`
            : (footnote ?? "Rank = position in each method's top-ranked list")}
        </span>
        {onDownload ? (
          <button type="button" onClick={onDownload} className="tap-target shrink-0 font-bold text-brand transition hover:text-brand-strong">
            CSV
          </button>
        ) : null}
      </div>
    </aside>
    </div>
  );
}
