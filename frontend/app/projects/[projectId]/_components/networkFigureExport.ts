import type { Core } from "cytoscape";
import type { NetworkMetric } from "./networkVisualEncoding";

export type NetworkFigureContext = {
  metric: NetworkMetric;
  methodCount: number;
  scope: string;
  geneCount: number;
  edgeCount: number;
  matchingEdges: number;
  methods: string[];
  filters: string;
  focus: string | null;
  highlightedMethod: string | null;
  selectionRule?: string;
};

export async function exportNetworkFigure(
  cy: Core,
  format: "png" | "svg",
  filename: string,
  context: NetworkFigureContext,
) {
  if (cy.scratch("galaxyBusy")) {
    throw new Error(
      "The network is still arranging. Please wait before exporting the updated view.",
    );
  }
  if (cy.destroyed() || !cy.elements().length) {
    throw new Error("There is no network to export.");
  }
  const { exportPublicationFigure } = await import("./network/publicationExport");
  return exportPublicationFigure(cy, format, filename, context);
}
