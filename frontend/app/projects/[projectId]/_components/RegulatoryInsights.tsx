"use client";
import { useMemo } from "react";
import type { AggregatedEdge, AlgorithmCatalogItem, AlgorithmStoredResult } from "../_lib/types";
import { edgesForScope } from "../_lib/resultScores";
import { orient } from "../_lib/regulatoryInsights";
import Robustness from "./Robustness";
import { Activity } from "./ExpressionPlate";

type Props = {
  panel: "robustness" | "activity";
  projectId: string;
  scope: string;
  scopeLabel: string;
  methods: string[];
  metadata: Map<string, AlgorithmCatalogItem>;
  results: Record<string, AlgorithmStoredResult>;
  allEdges: AggregatedEdge[];
  initialGene: string;
  openGene: (gene: string) => void;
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
  allEdges,
  initialGene,
  openGene,
  reference,
}: Props) {
  const input = useMemo(
    () =>
      panel === "robustness"
        ? methods
            .filter((id) => id !== "CELLORACLE" && metadata.get(id)?.directed === true)
            .map((id) => ({ id, edges: edgesForScope(results[id], scope) }))
        : [],
    [methods, scope, results, metadata, panel],
  );
  const graph = useMemo(() => panel === "activity" ? orient(allEdges) : [], [panel, allEdges]);
  if (panel === "robustness") return <Robustness input={input} reference={reference} />;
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
}
