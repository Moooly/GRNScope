"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { AggregatedEdge, AlgorithmCatalogItem, AlgorithmStoredResult } from "../_lib/types";
import { edgesForScope } from "../_lib/resultScores";
import { orient } from "../_lib/regulatoryInsights";
import { InsightEmptyState } from "./InsightPrimitives";
import { field, note } from "./AnalysisPlate";
import Robustness from "./Robustness";
import Architecture from "./Architecture";
import GeneExplorer from "./GeneExplorer";
import { Activity } from "./ExpressionPlate";

type Props = {
  panel: "explorer" | "robustness" | "architecture" | "activity";
  projectId: string;
  scope: string;
  scopeLabel: string;
  methods: string[];
  metadata: Map<string, AlgorithmCatalogItem>;
  results: Record<string, AlgorithmStoredResult>;
  edges: AggregatedEdge[];
  allEdges: AggregatedEdge[];
  initialGene: string;
  openGene: (gene: string) => void;
  showNetwork: (gene: string) => void;
  filterSummary: ReactNode;
  reference?: { source: string; target: string }[];
};
export default function RegulatoryInsights({
  panel,
  projectId,
  scope,
  scopeLabel,
  methods,
  metadata,
  results,
  edges,
  allEdges,
  initialGene,
  openGene,
  showNetwork,
  filterSummary,
  reference,
}: Props) {
  const [pool, setPool] = useState(() =>
    panel === "explorer" &&
    initialGene &&
    !edges.some((e) => e.source === initialGene || e.target === initialGene)
      ? "all"
      : "filtered",
  );
  const input = useMemo(
    () =>
      panel === "robustness"
        ? methods
            .filter((id) => id !== "CELLORACLE" && metadata.get(id)?.directed === true)
            .map((id) => ({ id, edges: edgesForScope(results[id], scope) }))
        : [],
    [methods, scope, results, metadata, panel],
  );
  const graph = useMemo(() => {
    if (panel === "robustness") return [];
    if (panel === "activity") return orient(allEdges);
    const list = pool === "filtered" ? edges : allEdges;
    const size = pool === "filtered" || pool === "all" ? list.length : Number(pool);
    return orient(list.slice(0, panel === "architecture" ? Math.min(size, 5000) : size));
  }, [panel, edges, allEdges, pool]);
  if (panel === "robustness") return <Robustness input={input} reference={reference} />;
  if (panel === "activity")
    return (
      <Activity
        projectId={projectId}
        scope={scope}
        scopeLabel={scopeLabel}
        edges={graph}
        initialGene={initialGene}
        openGene={openGene}
      />
    );
  return (
    <div className="space-y-4">
      <div className={"flex flex-wrap items-center gap-x-4 gap-y-2 " + note}>
        <label>
          Analyze{" "}
          <select className={field} value={pool} onChange={(e) => setPool(e.target.value)}>
            <option value="filtered">Filtered network</option>
            {panel === "explorer" && <option value="all">All ranked edges</option>}
            {[100, 500, 2000, 5000].map((k) => (
              <option key={k} value={k}>
                Top {k} before filters
              </option>
            ))}
          </select>
        </label>
        <span>
          {graph.length.toLocaleString()} edges · {methods.length} {methods.length === 1 ? "method" : "methods"}{" "}
          · {scopeLabel}
        </span>
        {pool === "filtered" ? (
          <div className="flex flex-wrap gap-2 [&_button]:rounded-full [&_button]:bg-slate-100 [&_button]:px-2 [&_button]:py-1 [&_button:hover]:bg-slate-200">
            {filterSummary}
          </div>
        ) : (
          <span>Ordered by network rank, independent of graph filters.</span>
        )}
        {pool === "filtered" && graph.length < edges.length && (
          <span>
            Using the first 5,000 of {edges.length.toLocaleString()} filtered edges. Narrow the filters to
            analyze a smaller graph.
          </span>
        )}
      </div>
      {graph.length === 0 ? (
        <InsightEmptyState
          title="No edges in this selection"
          detail="Adjust the filters, choose a larger set of edges or select another method."
        />
      ) : panel === "architecture" ? (
        <Architecture edges={graph} openGene={openGene} />
      ) : (
        <GeneExplorer
          edges={graph}
          methods={methods}
          projectId={projectId}
          scope={scope}
          scopeLabel={scopeLabel}
          initialGene={initialGene}
          showNetwork={showNetwork}
          filtered={pool === "filtered"}
        />
      )}
    </div>
  );
}
