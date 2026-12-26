"use client";
import { useMemo } from "react";
import type { AggregatedEdge } from "../_lib/types";
import { orient } from "../_lib/regulatoryInsights";
import { Activity } from "./ExpressionPlate";

type Props = {
  projectId: string;
  scope: string;
  scopeLabel: string;
  allEdges: AggregatedEdge[];
  initialGene: string;
  openGene: (gene: string) => void;
};
export default function RegulatoryInsights({ allEdges, ...rest }: Props) {
  const edges = useMemo(() => orient(allEdges), [allEdges]);
  return <Activity {...rest} edges={edges} />;
}
