import { useMemo, useState } from "react";
import { retention, type Rankings } from "../_lib/regulatoryInsights";
import { Axes, field, Plate, Label, pct, short, StatLine, useCalculation, Scale, note } from "./AnalysisPlate";
import { FIG_CATEGORICAL, FIG_RDBU, divergingRdBu, rampText } from "./figureTheme";
import { InsightEmptyState } from "./InsightPrimitives";

export default function Robustness({
  input,
  reference,
}: {
  input: Rankings;
  reference?: { source: string; target: string }[];
}) {
  const job = useMemo(() => ({ kind: "robustness" as const, input }), [input]);
  const { value, error } = useCalculation(job);
  const [limit, choose] = useState(20),
    [offset, setOffset] = useState(0);
  const [sort, setSort] = useState("rank");
  const [highlight, setHighlight] = useState("");
  const truth = useMemo(
    () => new Set(reference?.map((e) => JSON.stringify([e.source, e.target]))),
    [reference],
  );
  if (!value) return <p role="status">{error ?? "Recalculating consensus ranks…"}</p>;
  const { methods, rows } = value;
  if (methods.length < 3)
    return (
      <InsightEmptyState
        title="Choose at least three directed methods"
        detail="Use Methods to select completed methods in the same scope. Undirected methods and CellOracle are excluded from this comparison."
      />
    );
  const k = Math.min(rows.length, limit);
  const { stable, lost } = retention(rows, k);
  const list = rows.slice(0, k).map((e) => ({
    ...e,
    kept: e.ranks.filter((r) => r !== null && r <= k).length,
    matched: truth.has(JSON.stringify([e.source, e.target])),
  }));
  if (sort !== "rank") list.sort((a, b) => (sort === "sensitive" ? a.kept - b.kept : b.kept - a.kept));
  const start = offset >= k ? 0 : offset;
  const displayed = list.slice(start, start + 20);
  const thresholds = [
    ...new Set([1, 5, 10, 20, 30, 40, 50, 75, 100, 150, 200, rows.length, k].filter((n) => n <= rows.length)),
  ].sort((a, b) => a - b);
  const series = thresholds.map((t) => ({ t, ...retention(rows, t) }));
  const w = 450 / methods.length;
  const height = Math.max(540, 145 + displayed.length * 22);
  const selected = methods.indexOf(highlight);
  return (
    <Plate
      title="Consensus robustness"
      name={"robustness-top-" + k}
      description="Does an edge stay near the top when you leave out one method at a time?"
      height={height}
      controls={
        <>
          <label className={note}>
            Top edges{" "}
            <select
              className={field}
              value={limit}
              onChange={(e) => {
                choose(+e.target.value);
                setOffset(0);
              }}
            >
              {[10, 20, 50, 100, 200].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <select
            aria-label="Order predictions"
            className={field}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setOffset(0);
            }}
          >
            <option value="rank">Consensus rank</option>
            <option value="sensitive">Most sensitive</option>
            <option value="stable">Most stable</option>
          </select>
          <select
            aria-label="Highlight omission"
            className={field}
            value={selected < 0 ? "" : highlight}
            onChange={(e) => setHighlight(e.target.value)}
          >
            <option value="">All omissions</option>
            {methods.map((id) => (
              <option key={id} value={id}>
                Without {id}
              </option>
            ))}
          </select>
          {k > 20 && (
            <select
              className={field}
              aria-label="Row range"
              value={start}
              onChange={(e) => setOffset(+e.target.value)}
            >
              {Array.from({ length: Math.ceil(k / 20) }, (_, i) => (
                <option key={i} value={i * 20}>
                  {i * 20 + 1}–{Math.min(k, i * 20 + 20)}
                </option>
              ))}
            </select>
          )}
          <div className="w-full">
            <StatLine
              items={[
                ["Directed methods", methods.length],
                ["Always in top " + k, stable + " / " + k],
                ["Changed membership", k - stable],
                ["Largest loss", Math.max(...lost) + " edges"],
                ...(truth.size && stable
                  ? [
                      [
                        "Stable with reference match",
                        list.filter((e) => e.matched && e.kept === methods.length).length + " / " + stable,
                      ] as [string, string],
                    ]
                  : []),
              ]}
            />
          </div>
        </>
      }
      rows={[
        [
          "source",
          "target",
          "baseline_rank",
          "cutoff",
          "retained",
          "omissions",
          "reference_match",
          ...methods.map((id) => "rank_without_" + id),
        ],
        ...list.map((e) => [
          e.source,
          e.target,
          e.rank,
          k,
          e.kept,
          methods.length,
          truth.size ? Number(e.matched) : null,
          ...e.ranks,
        ]),
      ]}
      caption={
        <>
          <b>A</b> Numbers give the new rank after omitting the column method. Blue is a better rank, red is
          worse, and a dash means the pair lost all support.{" "}
          {truth.size ? "◆ marks a matching direction in the supplied reference." : ""} <b>B</b> Number of
          original top {k} edges displaced. <b>C</b> Fraction retained at each cutoff. Stability measures
          dependence on method choice, not correctness.
          <details className="mt-2">
            <summary className="cursor-pointer font-semibold text-brand">Ranking and eligibility</summary>Uses
            all scored pairs in the selected scope before graph filters. Directed, unconstrained methods only.
            Excludes CellOracle and undirected methods. We rank absolute raw scores within each method, count
            missing or zero scores at the mean remaining rank over all possible non-self pairs of observed
            genes, then average ranks. Ties use gene name order. The universe can differ from Benchmark, which
            uses reference genes. The CSV includes all {k} selected edges.
          </details>
        </>
      }
    >
      <Label x={6} y={24} letter="A">
        Rank after method omission
      </Label>
      <Scale
        x={425}
        y={22}
        left={"−" + k}
        right={"+" + k + " ranks"}
        color={(v) => divergingRdBu(v * 2 - 1, 1)}
      />
      <text x="8" y="111" fontWeight="bold">
        Rank
      </text>
      <text x="54" y="111" fontWeight="bold">
        Directed pair
      </text>
      <text x="690" y="111" textAnchor="middle" fontWeight="bold">
        Kept
      </text>
      {methods.map((id, i) => (
        <text
          key={id}
          fontWeight={i === selected ? 700 : 500}
          fontSize={11}
          transform={"translate(" + (216 + (i + 0.5) * w) + " 112) rotate(-51)"}
        >
          {short(id, 12)}
        </text>
      ))}
      {displayed.map((e, j) => (
        <g key={e.rank} transform={"translate(0 " + (120 + j * 22) + ")"}>
          <rect width="715" height="21" fill={j % 2 ? "#f4f7f9" : "white"} />
          <text x={34} y={15} textAnchor="end">
            {e.rank}
          </text>
          <text x={48} y={15} fontSize="11.5">
            {short(e.source, 10)} → {short(e.target, 10)}
            <title>
              {e.source} → {e.target}
            </title>
          </text>
          {truth.size > 0 && e.matched && (
            <text x={200} y={15} fill="#007f70">
              ◆
            </text>
          )}
          {e.ranks.map((r, i) => {
            const diff = r === null ? 0 : r - e.rank;
            return (
              <g key={i} opacity={selected >= 0 && selected !== i ? 0.35 : 1}>
                <title>
                  {methods[i]} omitted · {e.source} → {e.target} · {r ?? "absent"}
                </title>
                <rect
                  x={216 + i * w}
                  width={w - 1}
                  height={21}
                  fill={r === null ? "#d4dce4" : divergingRdBu(diff, k)}
                />
                <text
                  x={216 + (i + 0.5) * w}
                  y={15}
                  fontSize={11}
                  textAnchor="middle"
                  fill={rampText(FIG_RDBU, 0.5 + (0.5 * diff) / k)}
                >
                  {r === null ? "–" : r > 9999 ? "10k+" : r}
                </text>
              </g>
            );
          })}
          <text
            fontWeight="bold"
            x={690}
            y={15}
            textAnchor="middle"
            fill={e.kept === methods.length ? "#116959" : "#34485a"}
          >
            {e.kept}/{methods.length}
          </text>
        </g>
      ))}
      <Label x={746} y={24} letter="B">
        Edges displaced · top {k}
      </Label>
      {methods.map((id, i) => (
        <g
          key={id}
          transform={"translate(750 " + (45 + (210 * i) / methods.length) + ")"}
          opacity={selected >= 0 && selected !== i ? 0.35 : 1}
        >
          <text x={90} y={11} textAnchor="end" fontSize={11}>
            {short(id, 12)}
          </text>
          <rect x={100} width={162} height={12} fill="#edf1f5" />
          <rect
            x={100}
            width={(162 * lost[i]) / Math.max(...lost, 1)}
            height={12}
            fill={FIG_CATEGORICAL[i % 10]}
          />
          <text x={275} y={11}>
            {lost[i]}
          </text>
        </g>
      ))}
      <Label x={746} y={294} letter="C">
        Sensitivity to cutoff
      </Label>
      <Axes
        x={803}
        y={324}
        w={226}
        h={height - 389}
        x1={rows.length}
        xLabel="Top K edges"
        yLabel="Fraction retained"
      />
      {methods.map((id, i) => (
        <polyline
          key={id}
          points={series
            .map((s) => 803 + (226 * s.t) / rows.length + "," + (324 + ((height - 389) * s.lost[i]) / s.t))
            .join(" ")}
          fill="none"
          strokeWidth={selected === i ? 3 : 1.6}
          opacity={selected >= 0 && selected !== i ? 0.18 : 0.9}
          stroke={FIG_CATEGORICAL[i % 10]}
        >
          <title>{id} omitted</title>
        </polyline>
      ))}
      <path
        stroke="#333"
        strokeDasharray="4 3"
        d={"M" + (803 + (226 * k) / rows.length) + " 324v" + (height - 389)}
      />
      <text x="748" y={height - 6} fontSize="11">
        Dashed line · K = {k} | All omissions · {pct(stable / k)} retained
      </text>
    </Plate>
  );
}
