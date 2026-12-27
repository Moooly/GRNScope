"use client";

import { useState } from "react";
import { benchmarkEdgeKey, computeBeelineBenchmarkMetrics } from "../projects/[projectId]/_lib/benchmark";
import { compareRankings, indexRanking } from "../projects/[projectId]/_lib/comparisonMetrics";

const frame = "my-6 rounded-2xl border border-brand-line bg-brand-tint p-4 sm:p-6";
const button = "rounded-lg border border-brand-line bg-white px-3 py-2 text-sm font-semibold text-brand-strong aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white";
const number = "block text-xl font-bold tabular-nums text-ink";

const ranks = [1, 2, 3, null, 1];
const scores = ranks.map(rank => rank === null ? 0 : 1 - (rank - 1) / 4);

export function RecoveryExample() {
  const [top, setTop] = useState(20);
  const threshold = 1 - top / 100;
  const recovered = scores.filter(score => score >= threshold).length;
  return <figure className={frame}>
    <figcaption className="font-bold text-ink">Worked example · One edge across five runs</figcaption>
    <p className="mt-1 text-sm leading-6">Each run keeps five candidate regulators for one target. Read down each column. Change the recovery cutoff to count a different set of runs.</p>
    <div role="group" aria-label="Example recovery cutoff" className="my-4 flex flex-wrap gap-2">
      {[20, 30, 50].map(value => <button key={value} type="button" className={button} aria-pressed={top === value} onClick={() => setTop(value)}>Top {value}%</button>)}
    </div>
    <table className="w-full text-center text-dense tabular-nums [&_th:first-child]:text-left [&_tr]:h-9">
      <thead><tr><th scope="col">Run</th>{ranks.map((_, i) => <th key={i} scope="col">{i + 1}</th>)}</tr></thead>
      <tbody className="divide-y divide-brand-line bg-white [&_th]:pl-1">
        <tr><th scope="row">Rank</th>{ranks.map((r, i) => <td key={i}>{r ?? "—"}</td>)}</tr>
        <tr><th scope="row">Score</th>{scores.map((s, i) => <td key={i}>{s}</td>)}</tr>
        <tr><th scope="row">Recovered</th>{scores.map((s, i) => <td key={i} className={s >= threshold ? "bg-teal-100 font-bold text-teal-900" : "text-slate-600"}>{s >= threshold ? "Yes" : "No"}</td>)}</tr>
      </tbody>
    </table>
    <div aria-live="polite" className="mt-4 grid grid-cols-2 gap-3 text-sm leading-6">
      <p>Evidence<span className={number}>0.65</span>3.25 ÷ 5 runs</p>
      <p>Confidence<span className={number}>{20 * recovered}%</span>{recovered} of 5 scores ≥ {threshold.toFixed(2)}</p>
    </div>
    <p className="mt-3 text-sm leading-6">The edge is absent in run 4. Its zero stays in the average. At Top 30%, the second run qualifies because its score of 0.75 clears 0.70.</p>
  </figure>;
}

const variants = [
  ["Same order", ["A", "B", "C", "D"]],
  ["Reverse order", ["D", "C", "B", "A"]],
  ["Replace first", ["E", "B", "C", "D"]],
  ["Replace last", ["A", "B", "C", "E"]],
] as const;

export function AgreementExample() {
  const [example, setExample] = useState(1);
  const lists = [variants[0][1], variants[example][1]];
  const [first, second] = lists.map(list => indexRanking([...list]));
  return <figure className={frame}>
    <figcaption className="font-bold text-ink">Worked example · Same edges, different ranks</figcaption>
    <p className="mt-1 text-sm leading-6">Each letter represents one edge. Rank 1 is on the left. Choose an ordering for the second method.</p>
    <div className="my-4 flex flex-wrap gap-2" role="group" aria-label="Example edge order">
      {variants.map(([name], i) => <button key={name} type="button" aria-pressed={example === i} className={button} onClick={() => setExample(i)}>{name}</button>)}
    </div>
    <div aria-live="polite">
      {lists.map((list, i) => <div className="mb-1 grid grid-cols-[5rem_repeat(4,1fr)] items-center gap-1 text-sm font-semibold" key={i}>
        Method {i + 1}
        {list.map(key => <span key={key} className={"rounded py-2 text-center " + (first.has(key) && second.has(key) ? "bg-white text-ink" : "bg-amber-100 text-amber-900")}>{key}</span>)}
      </div>)}
      <div className="mt-4 grid grid-cols-3 gap-1 text-dense">
        {(["jaccard", "rbo", "spearman"] as const).map((metric, i) => <p key={metric}>{["Jaccard", "Top-rank", "Spearman"][i]}<span className={number}>{compareRankings(first, second, metric).toFixed(3)}</span></p>)}
      </div>
    </div>
    <p className="mt-3 text-sm leading-6">Reverse the list to keep Jaccard at 1 while Spearman falls to −1. Then replace the first and last edges in turn. Both replacements leave three shared edges out of five distinct edges, but the first changes Top-rank more.</p>
  </figure>;
}

// Unique weights give one curve point per added prediction, after the initial point.
const predictions = ["AB", "AC", "BC", "CD", "BD", "DA", "EB", "DE"].map(([source, target], i) =>
  ({ source, target, weight: 8 - i }));
const truth = new Set(["AB", "BC", "CD", "DE"].map(([a, b]) => benchmarkEdgeKey(a, b)));
const curves = computeBeelineBenchmarkMetrics({
  algorithmId: "example",
  candidateGenes: new Set("ABCDE"),
  possibleEdges: 20,
  edges: predictions,
  truth,
  truthSigns: new Map(),
});

export function CurveExample() {
  const [count, setCount] = useState(5);
  const hits = predictions.slice(0, count).filter(edge => truth.has(benchmarkEdgeKey(edge.source, edge.target))).length;
  return <figure className={frame}>
    <figcaption className="font-bold text-ink">Worked example · One cutoff, two curves</figcaption>
    <p className="mt-1 text-sm leading-6">Five genes give 20 possible directed pairs. Four are in the reference. Move the slider to include more of the eight ranked predictions. Each highlighted dot shows the same selection.</p>
    <label className="mt-4 flex flex-wrap items-center gap-x-4 text-sm font-semibold text-ink">
      Top {count} {count === 1 ? "prediction" : "predictions"}
      <input type="range" min="1" max={predictions.length} value={count} className="h-10 min-w-0 flex-1 accent-brand"
        onChange={event => setCount(event.target.valueAsNumber)} />
    </label>
    <div className="grid gap-3 sm:grid-cols-2">
      {(["pr", "roc"] as const).map(kind => {
        const pr = kind === "pr";
        const points = curves[kind];
        const x = (value: number) => 49 + value * 208;
        const y = (value: number) => 190 - value * 149;
        const selected = points[count];
        const title = pr ? "A   Precision–recall" : "B   ROC";
        return <svg key={kind} className="w-full rounded-lg bg-white" role="img" viewBox="0 0 280 238"
          aria-label={title + " at " + selected.x.toFixed(3) + ", " + selected.y.toFixed(3)} fontSize="12" fill="#263e50">
          <text x="14" y="23" fontWeight="700" fontSize="14">{title}</text>
          <text x="262" y="23" textAnchor="end">Area {(pr ? curves.auprc : curves.auroc).toFixed(3)}</text>
          {[0, 0.5, 1].map(value => <g key={value}>
            <path d={`M49 ${y(value)}H257 M${x(value)} 41V190`} stroke="#e2e8f0"/>
            <text x="40" y={y(value) + 4} textAnchor="end">{value}</text>
            <text x={x(value)} y="207" textAnchor="middle">{value}</text>
          </g>)}
          <path d="M49 41V190H257" stroke="#465767" fill="none"/>
          <text x="153" y="227" textAnchor="middle">{pr ? "Recall" : "False-positive rate"}</text>
          <text transform="translate(15 116) rotate(-90)" textAnchor="middle">{pr ? "Precision" : "Recall"}</text>
          <path d={pr ? `M49 ${y(0.2)}H257` : "M49 190L257 41"} stroke="#64748b" strokeDasharray="5 4"/>
          <polyline points={points.map(p => x(p.x) + "," + y(p.y)).join(" ")} stroke="#096d96" strokeWidth="2" fill="none"/>
          <circle cx={x(selected.x)} cy={y(selected.y)} r="5.5" fill="#b4471d" stroke="white" strokeWidth="1.5"/>
        </svg>;
      })}
    </div>
    <p className="mt-3 text-sm font-semibold tabular-nums text-ink" aria-live="polite">
      True positives {hits} · False positives {count - hits} · Precision {curves.pr[count].y.toFixed(3)} · Recall {curves.pr[count].x.toFixed(3)} · FPR {curves.roc[count].x.toFixed(3)}
    </p>
    <p className="mt-2 text-sm leading-6">The dashed lines mark chance performance. Move from four to five predictions. The extra false positive lowers precision and increases FPR while recall stays fixed. The area uses the entire curve, so it stays the same.</p>
  </figure>;
}
