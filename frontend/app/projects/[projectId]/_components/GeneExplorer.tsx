import { useMemo, useState } from "react";
import type { AggregatedEdge } from "../_lib/types";
import { shortestPath, commonRegulators } from "../_lib/regulatoryInsights";
import { hasDirection } from "./networkVisualEncoding";
import { InsightEmptyState } from "./InsightPrimitives";
import {
  action,
  blue,
  field,
  GenePick,
  Label,
  link,
  note,
  pct,
  Plate,
  Scale,
  short,
  StatLine,
} from "./AnalysisPlate";
import { FIG_BLUES, rampText } from "./figureTheme";
import { ExpressionReport } from "./ExpressionPlate";

type Props = {
  edges: AggregatedEdge[];
  methods: string[];
  projectId: string;
  scope: string;
  scopeLabel: string;
  initialGene: string;
  filtered: boolean;
  showNetwork: (gene: string) => void;
};
const arrow = (e: AggregatedEdge) => (!hasDirection(e) ? "—" : e.sign < 0 ? "⊣" : "→");
const pair = (e: AggregatedEdge) => e.source + " " + arrow(e) + " " + e.target;

export default function GeneExplorer({
  edges,
  methods,
  projectId,
  scope,
  scopeLabel,
  initialGene,
  filtered,
  showNetwork,
}: Props) {
  const genes = useMemo(() => [...new Set(edges.flatMap((e) => [e.source, e.target]))].sort(), [edges]);
  const [chosen, pick] = useState(initialGene),
    [mode, setMode] = useState("profile");
  const [destination, setDestination] = useState("");
  const gene = genes.includes(chosen) ? chosen : edges[0].source;
  const end = genes.includes(destination) ? destination : edges[0].target;
  const [text, setText] = useState("");
  const directed = edges.some(hasDirection);
  const links = useMemo(
    () =>
      mode === "path"
        ? shortestPath(edges, gene, end)
        : edges.filter((e) => e.source === gene || e.target === gene),
    [mode, edges, gene, end],
  );
  const [page, setPage] = useState(0);
  const offset = page < links.length ? page : 0;
  const list = links.slice(offset, offset + 18);
  const common = mode === "common";
  const profile = mode === "profile";
  const regulatory = links.filter((e) => e.target === gene && hasDirection(e)).length;
  const out = links.filter((e) => e.source === gene && hasDirection(e)).length;
  const open = (g: string) => {
    pick(g);
    setMode("profile");
    setPage(0);
  };
  const step = 430 / Math.max(1, methods.length);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <select
          className={field}
          aria-label="Explorer tool"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setPage(0);
          }}
        >
          <option value="profile">Gene profile</option>
          <option value="common">Common regulators</option>
          <option value="path">Shortest directed path</option>
        </select>
        {!common && (
          <GenePick
            genes={genes}
            label={profile ? "Gene" : "From"}
            value={gene}
            onPick={(g) => {
              pick(g);
              setPage(0);
            }}
          />
        )}
        {mode === "path" && (
          <GenePick
            genes={genes}
            label="To"
            value={end}
            onPick={(g) => {
              setDestination(g);
              setPage(0);
            }}
          />
        )}
        {profile && filtered && (
          <button className={link + " text-sm"} onClick={() => showNetwork(gene)}>
            Focus in graph →
          </button>
        )}
      </div>
      {!directed && !profile ? (
        <InsightEmptyState
          title="This selection has no directed links"
          detail="Choose a direction-aware method or relax the filters."
        />
      ) : common ? (
        <Shared targets={text} setText={setText} genes={genes} edges={edges} open={open} />
      ) : !links.length ? (
        <InsightEmptyState
          title={gene === end ? "Choose two different genes" : "No directed path in this selection"}
          detail="Try reversing the endpoints or including more edges."
        />
      ) : (
        <Plate
          title={
            profile
              ? gene + " · regulatory neighborhood"
              : gene + " → " + end + " · " + links.length + (links.length === 1 ? " step" : " steps")
          }
          name={profile ? "gene-profile" : "directed-path"}
          height={176 + list.length * 26}
          controls={
            <div className="w-full">
              {profile ? (
                <StatLine
                  items={[
                    ["Upstream links", regulatory],
                    ["Downstream links", out],
                    ["Undirected", links.length - regulatory - out],
                    ["Methods", methods.length],
                  ]}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {[gene, ...links.map((e) => e.target)].map((g, i) => (
                    <span key={g}>
                      {i > 0 ? " → " : ""}
                      <button className={link} onClick={() => open(g)}>
                        {g}
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {links.length > 18 && (
                <select
                  aria-label="Edge range"
                  className={field}
                  value={offset}
                  onChange={(e) => setPage(+e.target.value)}
                >
                  {Array.from({ length: Math.ceil(links.length / 18) }, (_, i) => (
                    <option key={i} value={i * 18}>
                      Edges {i * 18 + 1}–{Math.min(links.length, i * 18 + 18)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          }
          rows={[
            ["source", "target", "directed", "sign", "evidence", "bootstrap_confidence", "support", ...methods],
            ...links.map((e) => [
              e.source,
              e.target,
              Number(hasDirection(e)),
              e.sign,
              e.score,
              e.bootstrapVerified ? e.confidence : null,
              e.count,
              ...methods.map((id) => e.perAlgorithmScores[id]),
            ]),
          ]}
          caption={
            <>
              <b>A</b>{" "}
              {profile
                ? "Neighbors in network rank order."
                : "One shortest route by number of directed steps. A path does not establish a causal chain."}{" "}
              Arrows show direction, bars indicate repression and a dash marks unresolved direction. <b>B</b>{" "}
              Per-method evidence for the pair, including methods that cannot resolve direction. <b>C</b>{" "}
              Evidence and verified bootstrap recovery, each on a 0–1 scale. Missing recovery is marked with a
              dash.
            </>
          }
          extra={
            profile ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                <span className={note}>Open neighbor</span>
                {[...new Set(list.map((e) => (e.source === gene ? e.target : e.source)))].map((g) => (
                  <button
                    key={g}
                    onClick={() => open(g)}
                    className="rounded-lg bg-brand-soft px-3 py-1.5 font-semibold text-brand-strong hover:underline"
                  >
                    {g}
                  </button>
                ))}
              </div>
            ) : null
          }
        >
          <Label x={6} y={21} letter="A">
            {profile ? short(gene, 22) + " · links" : "Shortest path"}
          </Label>
          <Label x={268} y={21} letter="B">
            Method evidence
          </Label>
          <Scale x={547} y={18} color={blue} left="0" right="1" />
          <Label x={740} y={21} letter="C">
            Edge statistics
          </Label>
          {methods.map((id, i) => (
            <text
              key={id}
              fontSize={11}
              transform={"translate(" + (269 + step * (i + 0.5)) + " 116) rotate(-55)"}
            >
              {short(id, 13)}
            </text>
          ))}
          <text x={8} y={115}>
            Relationship
          </text>
          {["Evidence", "Recovery"].map((s, i) => (
            <text x={745 + i * 160} y={115} key={s}>
              {s}
            </text>
          ))}
          {list.map((e, j) => (
            <g key={e.key} transform={"translate(0 " + (124 + 26 * j) + ")"}>
              <rect width={1050} height={25} fill={j % 2 ? "#f5f8fb" : "#fff"} />
              <text x={8} y={17} fontWeight="bold">
                {short(e.source, 14)} {arrow(e)} {short(e.target, 14)}
                <title>{pair(e)}</title>
              </text>
              {methods.map((id, i) => {
                const v = e.perAlgorithmScores[id];
                return (
                  <g key={id}>
                    <title>
                      {id} · {pair(e)} · {v?.toFixed(3) ?? "unreported"}
                    </title>
                    <rect
                      x={268 + step * i}
                      width={step - 1}
                      height={24}
                      fill={v === undefined ? "#eceff2" : blue(v)}
                    />
                    <text
                      x={268 + step * (i + 0.5)}
                      y={16}
                      fontSize={11}
                      textAnchor="middle"
                      fill={rampText(FIG_BLUES, v ?? 0)}
                    >
                      {v?.toFixed(2) ?? "–"}
                    </text>
                  </g>
                );
              })}
              {[e.score, e.bootstrapVerified ? e.confidence : null].map((v, i) => (
                <g key={i} transform={"translate(" + (745 + i * 160) + " 7)"}>
                  <rect width={96} height={10} fill="#e5ebef" />
                  {v !== null && <rect width={96 * v} height={10} fill={i ? "#168375" : "#24649b"} />}
                  <text x={103} y={10}>
                    {v === null ? "–" : pct(v)}
                  </text>
                </g>
              ))}
            </g>
          ))}
          <text x={8} y={158 + list.length * 26} fill="#526579">
            Edges {offset + 1}–{offset + list.length} of {links.length} · {methods.length} selected methods ·{" "}
            {short(scopeLabel, 30)}
          </text>
        </Plate>
      )}
      {profile && <ExpressionReport projectId={projectId} scope={scope} scopeLabel={scopeLabel} gene={gene} targets={[]} />}
    </div>
  );
}

function Shared({
  targets,
  setText,
  genes,
  edges,
  open,
}: {
  targets: string;
  setText: (s: string) => void;
  genes: string[];
  edges: AggregatedEdge[];
  open: (s: string) => void;
}) {
  const input = [...new Set(targets.split(/[\s,;]+/).filter(Boolean))];
  const query = input.slice(0, 24);
  const results = commonRegulators(edges, query);
  const missing = query.filter((g) => !genes.includes(g));
  const list = results.slice(0, 20);
  const step = Math.min(68, 633 / Math.max(1, query.length));
  const example = new Map<string, Set<string>>();
  for (const e of edges)
    if (hasDirection(e)) {
      if (!example.has(e.source)) example.set(e.source, new Set());
      example.get(e.source)!.add(e.target);
    }
  const best = [...example.values()].sort((a, b) => b.size - a.size)[0];
  return (
    <div className="space-y-4">
      <label className="block text-sm font-semibold">
        Target genes
        <textarea
          value={targets}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          className={field + " mt-2 h-auto w-full py-3"}
          placeholder="Paste up to 24 gene names, separated by spaces, commas or line breaks"
        />
      </label>
      <div className={"flex flex-wrap gap-3 " + note}>
        {best && (
          <button className={action} onClick={() => setText([...best].slice(0, 6).join(", "))}>
            Use example from this network
          </button>
        )}
        {missing.length > 0 && <span>Outside selection · {missing.join(", ")}</span>}
      </div>
      {input.length > 24 ? (
        <p role="alert">Select up to 24 distinct genes.</p>
      ) : !query.length ? (
        <p className={note}>Find regulators shared by your targets. Use exact gene identifiers.</p>
      ) : !results.length ? (
        <p>No directed predictions for these targets in this selection.</p>
      ) : (
        <Plate
          title="Shared upstream regulators"
          name="common-regulators"
          height={165 + list.length * 25}
          rows={[
            ["regulator", "matched", "requested", "mean_evidence", ...query],
            ...results.map((r) => [
              r.gene,
              r.hits.size,
              query.length,
              r.mean,
              ...query.map((t) => r.hits.get(t)?.score),
            ]),
          ]}
          caption={
            <>
              Ranked by target coverage, then mean evidence across hits. Empty cells are unreported or filtered
              edges. All {query.length} requested genes count toward coverage. Showing {list.length} of{" "}
              {results.length} regulators.
            </>
          }
          extra={
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              {list.map((r) => (
                <button key={r.gene} className={link} onClick={() => open(r.gene)}>
                  {r.gene} ↗
                </button>
              ))}
            </div>
          }
        >
          <Label x={5} y={21} letter="A">
            Regulator × target evidence
          </Label>
          <Scale x={506} y={20} left="0" right="1" color={blue} />
          <Label x={797} y={21} letter="B">
            Target coverage
          </Label>
          {query.map((g, i) => (
            <text key={g} transform={"translate(" + (132 + step * (i + 0.5)) + " 112) rotate(-55)"}>
              {short(g, 12)}
              <title>{g}</title>
            </text>
          ))}
          {list.map((r, j) => (
            <g key={r.gene} transform={"translate(0 " + (123 + 25 * j) + ")"}>
              <text x={8} y={16}>
                {short(r.gene)}
              </text>
              {query.map((g, i) => {
                const v = r.hits.get(g)?.score;
                return (
                  <g key={g}>
                    <rect
                      x={132 + step * i}
                      width={step - 1}
                      height={24}
                      fill={v === undefined ? "#f0f2f4" : blue(v)}
                    />
                    <text
                      textAnchor="middle"
                      x={132 + step * (i + 0.5)}
                      y={16}
                      fontSize={10}
                      fill={rampText(FIG_BLUES, v ?? 0)}
                    >
                      {v === undefined ? "–" : Math.round(v * 100) / 100}
                    </text>
                  </g>
                );
              })}
              <rect x={803} y={6} width={166} height={12} fill="#e9eff2" />
              <rect x={803} y={6} width={(166 * r.hits.size) / query.length} height={12} fill="#118278" />
              <text x={980} y={16}>
                {r.hits.size} / {query.length}
              </text>
            </g>
          ))}
        </Plate>
      )}
    </div>
  );
}
