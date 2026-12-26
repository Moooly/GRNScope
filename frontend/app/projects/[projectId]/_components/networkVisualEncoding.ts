import type { NetworkEdge } from "./networkGraphTypes";

export type NetworkMetric = "confidence" | "evidence" | "support";
export const NETWORK_COLORS = {
  node: "#476477",
  positive: "#2475ad",
  negative: "#c46b32",
  unknown: "#8b95a0",
  selection: "#bb983e",
};

export function numericMetric(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : null;
}

export function edgeMetric(
  edge: NetworkEdge,
  metric: NetworkMetric,
  methodCount: number,
): number | null {
  if (metric === "confidence")
    return edge.bootstrapVerified !== true
      ? null
      : numericMetric(edge.confidence);
  if (metric === "evidence") return numericMetric(edge.score);
  return methodCount > 0 ? numericMetric(edge.count / methodCount) : null;
}

// Absolute scales: removing other edges must never change this edge's width.
export function metricWidth(value: number | null): number {
  return value === null ? 1 : 0.8 + value * 2;
}

export function percent(value: number | null | undefined): string {
  const number = numericMetric(value);
  return number === null
    ? "Unavailable"
    : number > 0 && number < 0.005
      ? "<1%"
      : number < 1 && number > 0.995
        ? ">99%"
        : `${Math.round(number * 100)}%`;
}
export function evidenceText(value: number | null | undefined): string {
  const number = numericMetric(value);
  return number === null ? "Unavailable" : number.toFixed(2);
}
export function hasDirection(
  edge: Pick<
    NetworkEdge,
    "direction" | "directionCoverage" | "directionConfidence"
  >,
): boolean {
  return (
    edge.direction !== 0 &&
    edge.directionCoverage > 0 &&
    edge.directionConfidence !== null &&
    edge.directionConfidence > 0
  );
}
export function displayEndpoints(edge: NetworkEdge) {
  return edge.direction === -1
    ? { source: edge.target, target: edge.source }
    : { source: edge.source, target: edge.target };
}
export function relationshipLabel(edge: NetworkEdge): string {
  const { source, target } = displayEndpoints(edge);
  return `${source} ${hasDirection(edge) ? (edge.sign < 0 ? "⊣" : "→") : "—"} ${target}`;
}
