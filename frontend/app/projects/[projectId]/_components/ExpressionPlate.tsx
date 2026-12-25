import { useEffect, useMemo, useState } from "react";
import { downloadBlob, downloadCsv } from "../_lib/downloads";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";
import type { AggregatedEdge } from "../_lib/types";
import { InsightEmptyState } from "./InsightPrimitives";
import { hasDirection } from "./networkVisualEncoding";
import { FIG_VIRIDIS, interpolateRamp } from "./figureTheme";
import {
  Axes,
  blue,
  field,
  GenePick,
  Label,
  link,
  note,
  pct,
  Plate,
  round,
  Scale,
  short,
  StatLine,
} from "./AnalysisPlate";

type Bin = { bin: number; time: number; n: number; mean: number[]; quartiles: number[] };
type Lineage = { name: string; time: (number | null)[]; bins: Bin[] };
type Report = {
  ids: string[];
  cells: number;
  genes: number;
  label: string;
  nonzero: number;
  quantiles: number[];
  expression: number[];
  activity?: number[];
  activity_quantiles?: number[];
  targets: string[];
  target_means: number[];
  embedding?: { x: number[]; y: number[]; genes: number; variance: number[] };
  lineages: Lineage[];
  time_unavailable?: boolean;
};
const viridis = (v: number) => interpolateRamp(FIG_VIRIDIS, v);
type Source = { projectId: string; scope: string; scopeLabel: string };
export function Activity({
  projectId,
  scope,
  scopeLabel,
  initialGene,
  edges,
  openGene,
}: Source & { initialGene: string; edges: AggregatedEdge[]; openGene: (gene: string) => void }) {
  const [selected, set] = useState(initialGene),
    [count, changeCount] = useState(10);
  const groups = useMemo(() => {
    const groups = new Map<string, AggregatedEdge[]>();
    for (const e of edges) {
      if (!hasDirection(e) || e.source === e.target || !e.score) continue;
      const row = groups.get(e.source) ?? [];
      row.push(e);
      groups.set(e.source, row);
    }
    return [...groups]
      .filter(([, row]) => row.length >= 2)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [edges]);
  if (!groups.length)
    return (
      <InsightEmptyState
        title="No eligible target sets"
        detail="Select a directed method with at least two distinct predicted targets per regulator. The expression matrix is required for scoring."
      />
    );
  const [gene, program] = groups.find(([g]) => g === selected) ?? groups[0];
  const targets = [...program]
    .sort((a, b) => b.score - a.score || a.target.localeCompare(b.target))
    .slice(0, count)
    .map((e) => e.target);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <GenePick label="Regulator" genes={groups.map(([g]) => g)} value={gene} onPick={set} />
        <label className={note}>
          Top targets{" "}
          <select value={count} className={field} onChange={(e) => changeCount(+e.target.value)}>
            {[3, 5, 10, 20, 50].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <button className={link + " text-sm"} onClick={() => openGene(gene)}>
          Gene profile →
        </button>
      </div>
      <p className={note}>
        Using {targets.length} of {program.length} directed targets ranked by evidence before graph filters. The
        score summarizes target expression regardless of predicted sign. It does not directly measure regulator
        activity.
      </p>
      <ExpressionReport projectId={projectId} scope={scope} scopeLabel={scopeLabel} gene={gene} targets={targets} />
    </div>
  );
}

export function ExpressionReport({
  projectId,
  scope,
  scopeLabel,
  gene,
  targets,
}: Source & { gene: string; targets: string[] }) {
  const body = JSON.stringify({ scope_id: scope, gene, targets });
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; error?: string; data?: Report }>();
  const key = JSON.stringify([projectId, attempt, body]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await apiFetch(API_BASE + "/projects/" + projectId + "/expression-report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });
        const data = await r.json();
        if (!r.ok)
          throw new Error(typeof data.detail === "string" ? data.detail : "Expression summary is unavailable.");
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({ key, error: error instanceof Error ? error.message : "Expression data unavailable." });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, key, projectId]);
  if (result?.key !== key)
    return (
      <p role="status" className={note}>
        Reading expression for {gene}…
      </p>
    );
  if (!result.data)
    return (
      <p role="alert">
        {result.error}{" "}
        <button className={link} onClick={() => retry((a) => a + 1)}>
          Retry
        </button>
      </p>
    );
  const exportCells = async () => {
    const r = await apiFetch(API_BASE + "/projects/" + projectId + "/expression-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope_id: scope, gene, targets, export: true }),
    });
    if (!r.ok) throw new Error("Could not export the expression matrix summary.");
    downloadBlob(await r.blob(), targets.length ? "all-cell-activity.csv" : "all-cell-expression.csv");
  };
  return <Plot key={key} data={result.data} gene={gene} scopeLabel={scopeLabel} exportCells={exportCells} />;
}

function domain(v: number[]) {
  const min = Math.min(...v),
    max = Math.max(...v);
  return min === max ? [min - 0.5, max + 0.5] : [min, max];
}
function scatter(
  x: number[],
  y: number[],
  values: number[],
  ids: string[],
  left: number,
  top: number,
  w: number,
  h: number,
  xLabel: string,
  yLabel: string,
  unit = false,
) {
  const [x0, x1] = domain(x),
    [y0, y1] = unit ? [0, 1] : domain(y);
  return (
    <>
      <Axes x={left} y={top} w={w} h={h} xLabel={xLabel} yLabel={yLabel} x0={x0} x1={x1} y0={y0} y1={y1} />
      {x.map((v, i) => (
        <circle
          key={i}
          cx={left + (w * (v - x0)) / (x1 - x0)}
          cy={top + h * (1 - (y[i] - y0) / (y1 - y0))}
          r={2.35}
          opacity={0.74}
          fill={viridis(values[i])}
        >
          <title>
            {ids[i]} · {round(v)}, {round(y[i])} · target score {round(values[i])}
          </title>
        </circle>
      ))}
    </>
  );
}

function Trend({
  lineage,
  x,
  y,
  w,
  h,
  max,
  min = 0,
  label,
}: {
  lineage: Lineage;
  x: number;
  y: number;
  w: number;
  h: number;
  max: number;
  min?: number;
  label: string;
}) {
  const bins = lineage.bins;
  const x0 = bins[0].time,
    x1 = bins[bins.length - 1].time;
  const pos = (v: number) => y + h - (h * (v - min)) / (max - min);
  const tx = (v: number) => x + (w * (v - x0)) / (x1 - x0);
  return (
    <>
      <Axes
        x={x}
        y={y}
        w={w}
        h={h}
        xLabel={"Pseudotime · " + short(lineage.name, 24)}
        yLabel={label}
        x0={x0}
        x1={x1}
        y0={min}
        y1={max}
      />
      {bins.map((b, i) => {
        const prev = bins[i - 1],
          cx = tx(b.time);
        return (
          <g key={i}>
            {prev && prev.bin === b.bin - 1 && (
              <line
                x1={tx(prev.time)}
                y1={pos(prev.mean[0])}
                x2={cx}
                y2={pos(b.mean[0])}
                stroke="#156785"
                strokeWidth={2}
              />
            )}
            <line
              x1={cx}
              x2={cx}
              y1={pos(b.quartiles[0])}
              y2={pos(b.quartiles[1])}
              stroke="#258b9b"
              opacity={0.4}
              strokeWidth={Math.min(10, w / 48)}
            />
            <circle cx={cx} cy={pos(b.mean[0])} r={3.2} fill="#135775" stroke="white">
              <title>
                Mean {round(b.mean[0])} · IQR {b.quartiles.map(round).join("–")} · n = {b.n}
              </title>
            </circle>
          </g>
        );
      })}
    </>
  );
}

function Histogram({
  v,
  x,
  y,
  w,
  h,
  label,
  unit = false,
}: {
  v: number[];
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  unit?: boolean;
}) {
  const [lo, hi] = unit ? [0, 1] : domain(v);
  const bins = Array<number>(25).fill(0);
  v.forEach((t) => bins[Math.min(bins.length - 1, Math.floor(((t - lo) / (hi - lo)) * bins.length))]++);
  const max = Math.max(...bins);
  return (
    <>
      <Axes x={x} y={y} w={w} h={h} x0={lo} x1={hi} y1={max} xLabel={label} yLabel="Cells" />
      {bins.map((n, i) => (
        <rect
          key={i}
          x={x + (i * w) / bins.length}
          y={y + h - (n / max) * h}
          width={w / bins.length - 1}
          height={(n / max) * h}
          fill={unit ? viridis((i + 0.5) / bins.length) : blue(0.74)}
        >
          <title>{n} cells</title>
        </rect>
      ))}
    </>
  );
}

function Plot({
  data: d,
  gene,
  scopeLabel,
  exportCells,
}: {
  data: Report;
  gene: string;
  scopeLabel: string;
  exportCells: () => Promise<void>;
}) {
  const [index, setIndex] = useState(0);
  const lineage = d.lineages[index];
  const scores = d.activity,
    pc = d.embedding;
  const q = d.quantiles;
  const vals = scores ?? d.expression;
  const width = lineage ? 425 : 943;
  const heat = !!(scores && lineage);
  const height = heat ? 576 + 19 * d.targets.length : 315;
  const n = d.ids.length;
  const ordered = Array.from({ length: n }, (_, i) => i).sort((i, j) => vals[i] - vals[j]);
  const title = scores ? "Regulatory activity · " + gene : "Expression · " + gene;
  return (
    <Plate
      title={title}
      description={
        scores
          ? "Relative expression of predicted targets within each cell."
          : "Expression distribution and changes along available lineages."
      }
      name={scores ? "regulatory-activity" : "gene-expression"}
      height={height}
      controls={
        <div className="w-full">
          <StatLine
            items={[
              ["Cells", d.cells.toLocaleString()],
              ["Matrix genes", d.genes.toLocaleString()],
              ["Nonzero " + gene, pct(d.nonzero / d.cells)],
              ["Median expression", round(q[2])],
              ...(scores
                ? ([
                    ["Matched targets", d.targets.length],
                    ["Median target score", round(d.activity_quantiles![2])],
                  ] as [string, number][])
                : []),
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {lineage ? (
              <label className={note}>
                Lineage{" "}
                <select className={field} value={index} onChange={(e) => setIndex(+e.target.value)}>
                  {d.lineages.map((l, i) => (
                    <option key={i} value={i}>
                      {l.name} · {l.bins.reduce((sum, b) => sum + b.n, 0)} cells
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className={note}>No usable pseudotime for this scope.</span>
            )}
            <span className={note}>
              {d.label} · {scopeLabel} · {n.toLocaleString()} cells plotted
            </span>
          </div>
        </div>
      }
      rows={[
        [
          "cell_id",
          "gene",
          "expression",
          ...(scores ? ["target_rank_score", "target_genes"] : []),
          ...(pc ? ["PC1", "PC2"] : []),
          ...d.lineages.map((l) => l.name),
        ],
        ...d.ids.map((id, i) => [
          id,
          gene,
          d.expression[i],
          ...(scores ? [scores[i], d.targets.join(";")] : []),
          ...(pc ? [pc.x[i], pc.y[i]] : []),
          ...d.lineages.map((l) => l.time[i]),
        ]),
      ]}
      csvLabel="Plotted cells"
      moreDownloads={[
        ...(n < d.cells ? [{ label: "All cells", format: "CSV", onSelect: exportCells }] : []),
        ...(lineage
          ? [
              {
                label: "Lineage statistics",
                format: "CSV",
                onSelect: () =>
                  downloadCsv("lineage-summary.csv", [
                    [
                      "gene",
                      "lineage",
                      "bin",
                      "cells",
                      "mean_pseudotime",
                      "q1",
                      "q3",
                      ...(scores ? ["mean_target_score"] : []),
                      "mean_expression",
                      ...d.targets.map((t) => "mean_rank_" + t),
                    ],
                    ...lineage.bins.map((b) => [
                      gene,
                      lineage.name,
                      b.bin + 1,
                      b.n,
                      b.time,
                      ...b.quartiles,
                      ...b.mean,
                    ]),
                  ]),
              },
            ]
          : []),
      ]}
      caption={
        <>
          {scores && (
            <>
              Per cell, we average the ranks of {d.targets.length} predicted targets across {d.genes} genes.
              Lowest = 0, highest = 1. Ties share a midrank. This unsigned score ignores activation and
              repression.{" "}
              {pc && (
                <>
                  PCA uses the {pc.genes} most variable nonconstant genes in the displayed cells, standardized
                  per gene.{" "}
                </>
              )}
            </>
          )}
          {n < d.cells && (
            <>Points, histograms and the plotted-cell CSV use a fixed sample of {n.toLocaleString()} cells. </>
          )}
          Summary statistics {lineage && "and trends "}use all eligible cells.
          {lineage && (
            <>
              {" "}
              Points on the trend show bin means, bars show the interquartile range. Empty intervals are left
              blank.{" "}
            </>
          )}
          {scores && (
            <details className="mt-2">
              <summary className={"cursor-pointer " + link}>Target set and average ranks</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {d.targets.map((t, i) => (
                  <span key={t} className="rounded bg-slate-100 px-2 py-1">
                    {t} · {round(d.target_means[i])}
                  </span>
                ))}
              </div>
            </details>
          )}
        </>
      }
    >
      {scores ? (
        <>
          <Label x={4} y={22} letter="A">
            {pc ? "Cell projection" : "Activity distribution"}
          </Label>
          <Label x={361} y={22} letter="B">
            {short(gene)} vs. targets
          </Label>
          <Label x={718} y={22} letter="C">
            {lineage ? "Target score by pseudotime" : "Target score by cell"}
          </Label>
          {pc ? (
            scatter(
              pc.x,
              pc.y,
              scores,
              d.ids,
              62,
              51,
              250,
              188,
              "PC1 (" + pct(pc.variance[0]) + ")",
              "PC2 (" + pct(pc.variance[1]) + ")",
            )
          ) : (
            <Histogram v={scores} x={62} y={51} w={250} h={188} unit label="Target score" />
          )}
          {scatter(
            d.expression,
            scores,
            scores,
            d.ids,
            415,
            51,
            250,
            188,
            short(gene) + " expression",
            "Target score",
            true,
          )}
          {lineage ? (
            <Trend lineage={lineage} x={771} y={51} w={252} h={188} max={1} label="Target score" />
          ) : (
            <Histogram v={scores} x={771} y={51} w={252} h={188} label="Target score" unit />
          )}
          <Scale x={137} y={304} color={viridis} left="Target score   0" right="1" width={142} />
          <text x={380} y={304} fill="#495866">
            n = {n} displayed cells · {d.targets.length} targets · {short(gene)} · {short(scopeLabel)}
          </text>
          {lineage && (
            <>
              <Label x={5} y={354} letter="D">
                Target expression ranks · {short(lineage.name, 28)}
              </Label>
              <Scale x={835} y={353} color={blue} left="Mean rank   0" right="1" width={147} />
              {d.targets.map((g, i) => (
                <g key={g} transform={"translate(0 " + (377 + i * 19) + ")"}>
                  <text x={132} y={13} textAnchor="end">
                    {short(g, 17)}
                    <title>{g}</title>
                  </text>
                  {lineage.bins.map((b) => (
                    <rect
                      key={b.bin}
                      x={143 + 33 * b.bin}
                      y={0}
                      width={32}
                      height={18}
                      fill={blue(b.mean[i + 2])}
                    >
                      <title>
                        {g} · {round(b.mean[i + 2])} · n = {b.n}
                      </title>
                    </rect>
                  ))}
                  <rect x={951} y={3} width={60 * d.target_means[i]} height={12} fill="#295a86" />
                  <text x={1054} y={13} textAnchor="end">
                    {d.target_means[i].toFixed(2)}
                  </text>
                </g>
              ))}
              <text x={955} y={369} fontSize={10}>
                All cells
              </text>
              <g transform={"translate(0 " + (386 + 19 * d.targets.length) + ")"}>
                <text x={132} y={36} textAnchor="end">
                  Cells per bin
                </text>
                {lineage.bins.map((b) => {
                  const h = (37 * b.n) / Math.max(...lineage.bins.map((t) => t.n));
                  return (
                    <g key={b.bin}>
                      <rect x={143 + 33 * b.bin} y={43 - h} height={h} width={32} fill="#68899d" />
                      <text x={159 + 33 * b.bin} y={58} fontSize={10} textAnchor="middle">
                        {b.n}
                      </text>
                    </g>
                  );
                })}
                <text x={143} y={81}>
                  {round(lineage.bins[0].time)}
                </text>
                <text x={935} y={81} textAnchor="end">
                  {round(lineage.bins.at(-1)!.time)}
                </text>
                <text x={535} y={81} textAnchor="middle">
                  Pseudotime · 24 equal-width bins →
                </text>
                <Label letter="E" x={5} y={118}>
                  Target score distribution
                </Label>
                <g transform="translate(263 100)">
                  {ordered.map((id, i) => (
                    <rect
                      key={id}
                      x={(762 * i) / n}
                      y={2}
                      width={762 / n + 0.35}
                      height={25}
                      fill={viridis(scores[id])}
                    >
                      <title>
                        {d.ids[id]} · {round(scores[id])}
                      </title>
                    </rect>
                  ))}
                  {["Min", "Q1", "Median", "Q3", "Max"].map((s, i) => (
                    <text
                      key={s}
                      x={190.5 * i}
                      y={47}
                      textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
                    >
                      {s} {round(d.activity_quantiles![i])}
                    </text>
                  ))}
                </g>
              </g>
            </>
          )}
        </>
      ) : (
        <>
          <Label x={5} y={22} letter="A">
            {short(gene, 24)} · expression distribution
          </Label>
          <Histogram v={d.expression} x={70} y={54} w={width} h={200} label={d.label} />
          {lineage && (
            <>
              <Label letter="B" x={549} y={22}>
                Expression along {short(lineage.name, 28)}
              </Label>
              <Trend
                lineage={lineage}
                x={601}
                y={54}
                w={425}
                h={200}
                min={q[0]}
                max={q[4] === q[0] ? q[0] + 1 : q[4]}
                label="Expression"
              />
            </>
          )}
        </>
      )}
    </Plate>
  );
}
