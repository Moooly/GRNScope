import { useMemo } from "react";
import type { AggregatedEdge } from "../../_lib/types";
import type { architecture } from "../../_lib/regulatoryInsights";
import { downloadCsv } from "../../_lib/downloads";
import { pct, useCalculation } from "../AnalysisPlate";
import { hasDirection } from "../networkVisualEncoding";

export type NetworkStructure = ReturnType<typeof architecture>;
const MAX_EDGES = 5000;

/** Communities, density and motifs of the displayed edges, found in a worker. */
export function useNetworkStructure(edges: AggregatedEdge[]) {
  const job = useMemo(() => ({
    kind: "architecture" as const,
    input: edges.slice(0, MAX_EDGES).map(e => ({ source: e.source, target: e.target, directed: hasDirection(e) })),
  }), [edges]);
  return useCalculation(job);
}

export function StructureSection({ structure, edgeCount, fileName }: { structure: NetworkStructure; edgeCount: number; fileName: string }) {
  const { nodes, groups, density, motifs } = structure;
  const items: [string, string | number, string][] = [
    ["Communities", groups, "Groups of closely connected genes"],
    ["Density", pct(density), "Share of all possible gene pairs that are linked"],
    ["Mutual pairs", motifs.mutual, "Two genes regulate each other"],
    ["Feed-forward loops", motifs.feedforward, "A regulates C directly and through B"],
    ["Three-cycles", motifs.feedback, "Three genes regulate each other in a circle"],
  ];
  const download = () => downloadCsv(`${fileName}-gene-measurements.csv`, [
    ["gene", "community", "degree", "in_degree", "out_degree", "page_rank", "betweenness", "motif_participation"],
    ...nodes.map(n => [n.gene, n.group, n.degree, n.incoming, n.outgoing, n.pageRank, n.between, n.motifs]),
  ]);
  return <section className="tp-section">
    <div className="tp-section-head"><h4>Network structure</h4><button type="button" className="tp-more-link" onClick={download} title="Community, degree, PageRank, betweenness and motifs of each gene">⤓ CSV</button></div>
    <dl className="tp-structure">{items.map(([label, value, about]) => <div key={label}>
      <dt>{label}<span>{about}</span></dt><dd>{typeof value === "number" ? value.toLocaleString() : value}</dd>
    </div>)}</dl>
    {edgeCount > MAX_EDGES && <p className="tp-empty">Measured on the first {MAX_EDGES.toLocaleString()} edges.</p>}
  </section>;
}
