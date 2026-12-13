import { useMemo, useState } from "react";
import type { AggregatedEdge } from "../_lib/types";
import { hasDirection } from "./networkVisualEncoding";
import {
  blue,
  field,
  Label,
  link,
  note,
  pct,
  Plate,
  round,
  short,
  StatLine,
  useCalculation,
} from "./AnalysisPlate";
import { FIG_CATEGORICAL as colors } from "./figureTheme";

const metrics = {
  degree: "Degree",
  outgoing: "Out-degree",
  incoming: "In-degree",
  pageRank: "PageRank",
  between: "Betweenness",
  motifs: "Motif count",
};
type Metric = keyof typeof metrics;
const color = (i: number) => colors[(i - 1) % colors.length];

export default function Architecture({
  edges,
  openGene,
}: {
  edges: AggregatedEdge[];
  openGene: (gene: string) => void;
}) {
  const job = useMemo(
    () => ({
      kind: "architecture" as const,
      input: edges.map((e) => ({ source: e.source, target: e.target, directed: hasDirection(e) })),
    }),
    [edges],
  );
  const { value, error } = useCalculation(job);
  const [group, setGroup] = useState(0),
    [metric, setMetric] = useState<Metric>("degree"),
    [page, setPage] = useState(0);
  if (!value) return <p role="status">{error ?? "Calculating communities and centrality…"}</p>;
  const { nodes, motifs, groups, density } = value;
  const active = group > groups ? 0 : group;
  const sorted = nodes
    .filter((n) => !active || n.group === active)
    .sort((a, b) => b[metric] - a[metric] || b.degree - a.degree || a.gene.localeCompare(b.gene));
  const visible = sorted.slice(0, 30).sort((a, b) => a.group - b.group);
  const index = new Map(visible.map((n, i) => [n.gene, i]));
  const step = Math.min(24, 420 / visible.length),
    size = step * visible.length;
  const hub = sorted.slice(0, 16);
  const start = page >= sorted.length ? 0 : page;
  const sizes = new Map<number, number>();
  nodes.forEach((n) => sizes.set(n.group, 1 + (sizes.get(n.group) ?? 0)));
  return (
    <Plate
      name={"network-architecture-" + metric + "-" + active}
      title="Network architecture"
      height={617}
      description="Find connected communities, high-degree hubs and genes that bridge different parts of the graph."
      controls={
        <>
          <select
            aria-label="Community"
            className={field}
            value={active}
            onChange={(e) => {
              setGroup(+e.target.value);
              setPage(0);
            }}
          >
            <option value="0">All communities</option>
            {Array.from({ length: groups }, (_, i) => (
              <option key={i} value={i + 1}>
                C{i + 1} · {sizes.get(i + 1)} genes
              </option>
            ))}
          </select>
          <label className={note}>
            Rank by{" "}
            <select
              className={field}
              value={metric}
              onChange={(e) => {
                setMetric(e.target.value as Metric);
                setPage(0);
              }}
            >
              {Object.entries(metrics).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <div className="w-full">
            <StatLine
              items={[
                ["Network genes", nodes.length],
                ["Communities", groups],
                ["Density", pct(density)],
                ["Mutual pairs", motifs.mutual],
                ["Feed-forward loops", motifs.feedforward],
                ["Three-cycles", motifs.feedback],
              ]}
            />
          </div>
        </>
      }
      rows={[
        [
          "gene",
          "community",
          "degree",
          "in_degree",
          "out_degree",
          "page_rank",
          "betweenness",
          "motif_participation",
        ],
        ...sorted.map((n) => [
          n.gene,
          n.group,
          n.degree,
          n.incoming,
          n.outgoing,
          n.pageRank,
          n.between,
          n.motifs,
        ]),
      ]}
      caption={
        <>
          <b>A</b> Rows are sources, columns are targets. Strips identify communities. The matrix shows the top{" "}
          {visible.length} genes sorted by community. <b>B–C</b> Rankings and motif counts use the entire
          filtered graph, even when viewing a single community. Select a gene in the table to open its profile.
          <details className="mt-2">
            <summary className={"cursor-pointer " + link}>How the graph is measured</summary>Degree, density,
            local modularity optimization and normalized shortest-path betweenness use unique undirected
            neighbors. Betweenness{" "}
            {nodes.length > 256 ? "uses 256 seeded source genes (approximate)" : "uses every gene"}. PageRank
            uses damping 0.85 and treats unresolved links as bidirectional. In-degree, out-degree and motifs use
            directed links only. A feed-forward loop has A → B, B → C and A → C. A three-cycle returns from C to
            A. Counts include overlapping motifs and ignore signs.
          </details>
        </>
      }
      extra={
        <>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_td]:p-2 [&_th]:p-2">
              <thead>
                <tr className="bg-slate-50 text-xs text-slate-600">
                  <th className="text-left">Gene</th>
                  <th>Community</th>
                  {Object.values(metrics).map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.slice(start, start + 10).map((n) => (
                  <tr key={n.gene} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="text-left">
                      <button className={link} onClick={() => openGene(n.gene)}>
                        {n.gene}
                      </button>
                    </td>
                    <td>
                      <span
                        className="mr-2 inline-block size-2 rounded-full"
                        style={{ backgroundColor: color(n.group) }}
                      />
                      C{n.group}
                    </td>
                    <td>{n.degree}</td>
                    <td>{n.outgoing}</td>
                    <td>{n.incoming}</td>
                    <td>{round(n.pageRank)}</td>
                    <td>{round(n.between)}</td>
                    <td>{n.motifs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sorted.length > 10 && (
            <div className="mt-3 flex justify-end gap-4 text-sm">
              <button
                className={link + " disabled:opacity-40"}
                disabled={!start}
                onClick={() => setPage(start - 10)}
              >
                Previous
              </button>
              {start + 1}–{Math.min(start + 10, sorted.length)} of {sorted.length}
              <button
                className={link + " disabled:opacity-40"}
                disabled={start + 10 >= sorted.length}
                onClick={() => setPage(start + 10)}
              >
                Next
              </button>
            </div>
          )}
        </>
      }
    >
      <Label letter="A" x={5} y={22}>
        Adjacency by community · {active ? "C" + active : "all groups"}
      </Label>
      <g transform={"translate(" + (114 + (420 - size) / 2) + " 130)"}>
        <rect width={size} height={size} fill="#f1f4f7" />
        {visible.map((n, i) => (
          <g key={n.gene}>
            <rect x={i * step} y={i * step} width={step} height={step} fill="#d7dfe7" />
            <path d={"M0 " + i * step + "h" + size + "M" + i * step + " 0v" + size} stroke="white" />
            <rect x={-10} y={i * step} width={7} height={step} fill={color(n.group)} />
            <rect y={-10} x={i * step} height={7} width={step} fill={color(n.group)} />
            <text x={-15} y={(i + 0.5) * step + 4} fontSize={11} textAnchor="end">
              {short(n.gene, 13)}
            </text>
            <text transform={"translate(" + (i + 0.5) * step + " -15) rotate(-60)"} fontSize={11}>
              {short(n.gene, 13)}
            </text>
          </g>
        ))}
        {edges.map((e) => {
          const a = index.get(e.source),
            b = index.get(e.target);
          if (a === undefined || b === undefined) return null;
          const directed = hasDirection(e);
          const cell = (row: number, col: number) => (
            <rect
              x={col * step + 1}
              y={row * step + 1}
              width={step - 2}
              height={step - 2}
              fill={!directed ? "#8895a4" : e.sign < 0 ? "#bf4524" : e.sign > 0 ? "#05746b" : "#265887"}
            >
              <title>
                {e.source} {directed ? "→" : "—"} {e.target} · evidence {round(e.score)}
              </title>
            </rect>
          );
          return (
            <g key={e.key}>
              {cell(a, b)}
              {!directed && cell(b, a)}
            </g>
          );
        })}
      </g>
      {["Activation", "Repression", "Unsigned", "Undirected"].map((s, i) => (
        <g key={s} transform={"translate(" + (54 + 124 * i) + " 587)"}>
          <rect width={12} height={12} fill={["#05746b", "#bf4524", "#265887", "#8895a4"][i]} />
          <text x={18} y={11}>
            {s}
          </text>
        </g>
      ))}
      <Label letter="B" x={566} y={22}>
        Gene ranking · {metrics[metric]}
      </Label>
      {["Gene", "Group", metrics[metric], "In", "Out"].map((s, i) => (
        <text key={i} x={[580, 692, 759, 981, 1024][i]} y={54} fontWeight="bold">
          {s}
        </text>
      ))}
      {hub.map((n, i) => (
        <g key={n.gene} transform={"translate(580 " + (68 + i * 24) + ")"}>
          <rect x={-6} y={-1} width="471" height="22" fill={i % 2 ? "white" : "#f5f8fa"} />
          <text y="14">{short(n.gene, 13)}</text>
          <text x="112" y="14" fill={color(n.group)} fontWeight="bold">
            C{n.group}
          </text>
          <rect x="178" y={4} width={(128 * n[metric]) / (hub[0][metric] || 1)} height="12" fill={blue(0.78)} />
          <text x="376" y="14" textAnchor="end">
            {round(n[metric])}
          </text>
          <text x="412" y="14" textAnchor="end">
            {n.incoming}
          </text>
          <text x="461" y="14" textAnchor="end">
            {n.outgoing}
          </text>
        </g>
      ))}
      <Label letter="C" x={566} y={485}>
        Directed motifs · whole network
      </Label>
      {["Mutual", "Feed-forward", "Three-cycle"].map((s, i) => (
        <g key={s} transform={"translate(" + (641 + 157 * i) + " 533)"} textAnchor="middle">
          <g stroke="#355770" fill="none" strokeWidth={1.5}>
            {i === 0 ? (
              <path d="M-22 -5H22l-6 -4m6 4 -6 4M22 6H-22l6 -4m-6 4 6 4" />
            ) : (
              <path
                d={
                  "M-26 14L-2 -20l-7 3m7 -3 0 7 M3 -20L26 14l-7 -3m7 3 -1 -7 M-23 18H23" +
                  (i === 1 ? "l-7 -4m7 4 -7 4" : "M-23 18l7 -4m-7 4 7 4")
                }
              />
            )}
          </g>
          {(i === 0
            ? [
                [-28, 0],
                [28, 0],
              ]
            : [
                [-29, 18],
                [0, -24],
                [29, 18],
              ]
          ).map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={5} fill="#147795" />
          ))}
          <text y="46">{s}</text>
          <text y="70" fontSize="18" fontWeight="bold">
            {[motifs.mutual, motifs.feedforward, motifs.feedback][i]}
          </text>
        </g>
      ))}
    </Plate>
  );
}
