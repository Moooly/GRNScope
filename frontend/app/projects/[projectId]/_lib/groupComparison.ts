import { PATHWAY_SOURCE_NAMES, type Pathway, type PathwayResult, type PathwaySources, type PathwayUnavailable } from "./pathways";

/** What the Groups page needs from GET /projects/{id}/group-comparison. */
export type GroupSide = "a" | "b";

export type GroupRegulator = {
  regulator: string;
  /** Activity in group B minus group A, in standard deviations. */
  difference: number;
  expression_difference: number;
  donors_a: number[];
  donors_b: number[];
  targets: { gene: string; effect: "up" | "down"; groups: string; difference: number }[];
  p_value?: number;
  q_value?: number;
  low?: number;
  high?: number;
  changed?: boolean;
};

export type GroupEdge = {
  source: string;
  target: string;
  directed: boolean;
  /** Whether either gene is a known regulator. */
  regulator: boolean;
  /** The group in which the edge is strong. */
  side: GroupSide;
  methods: string[];
  /** Average rank per method in [group A, group B]. null = beyond the weak cutoff. */
  ranks: Record<string, [number | null, number | null]>;
  /** Spearman correlation in [group A, group B], averaged over donors. */
  correlation: [number, number];
};

export type GroupGene = {
  gene: string;
  regulator: boolean;
  mean_a: number;
  mean_b: number;
  difference: number;
  donors_a: number[];
  donors_b: number[];
  p_value?: number;
  q_value?: number;
  changed?: boolean;
};

/** Index k-1: how many edges at least k methods agree on. */
type EdgeCounts = { regulator: number[]; all: number[] };

export type GroupReport = {
  comparison: {
    group_a: string;
    group_b: string;
    group_column: string;
    donor_column: string | null;
    cell_type: string | null;
    status: string;
    total_cells?: number | null;
    cells_a?: number | null;
    cells_b?: number | null;
    design?: { kind: "paired" | "unpaired" | "few" | "none"; testable: boolean; donors_a: string[]; donors_b: string[] } | null;
    edges?: { cells_per_group: number; gene_count: number; genes_left_out: string[]; available: boolean } | null;
  };
  methods: string[];
  completed_methods: string[];
  tf_list_used?: boolean;
  known_regulators?: string[];
  /** Finished methods without all four matched networks. */
  sat_out?: string[];
  regulators?: {
    tested: boolean;
    rows: GroupRegulator[];
    too_few_targets: number;
    minimum_effect: number;
    minimum_targets: number;
  } | null;
  edges?: {
    methods: string[];
    strong_rank: number;
    weak_rank: number;
    changed: GroupEdge[];
    /** Changes between halves of the same group, and of different groups. */
    noise: { within: EdgeCounts; between: EdgeCounts } | null;
    /** Share of the strongest edges that two such halves have in common. */
    similarity: { strongest: number; within: number; between: number } | null;
    shared: EdgeCounts;
  } | null;
  genes?: { tested: boolean; rows: GroupGene[] } | null;
  /** Pathways among the genes that are higher in each group. */
  pathways?: { available: true; sources: PathwaySources; a: PathwayResult; b: PathwayResult } | PathwayUnavailable | null;
};

export type GroupPathway = Pathway & { side: GroupSide; share: number; expected: number };

/** Pathways of both groups. `expected` is the share of all analyzed genes. */
export function groupPathways(pathways: GroupReport["pathways"]): GroupPathway[] {
  if (!pathways?.available) return [];
  return (["b", "a"] as const).flatMap(side => pathways[side].pathways.map(pathway => ({
    ...pathway, side, share: pathway.genes.length / pathway.size, expected: pathways[side].listed / pathways[side].background,
  })));
}

export type ReportEdges = NonNullable<GroupReport["edges"]>;

/** Edges with a known regulator, unless every edge is asked for. */
export const agreedEdges = (edges: ReportEdges, minimum: number, all: boolean) =>
  edges.changed.filter(edge => edge.methods.length >= minimum && (all || edge.regulator));

/** Start from two methods in agreement, when that leaves something to see. */
export function defaultAgreement(edges: ReportEdges, all: boolean) {
  return edges.methods.length > 1 && agreedEdges(edges, 2, all).length ? 2 : 1;
}

/**
 * Share of the changes that also appears within one group. It is measured on
 * half of the cells, so the full networks are likely a little less noisy.
 */
export function noiseShare(edges: ReportEdges, minimum: number, all: boolean) {
  const kind = all ? "all" : "regulator";
  const between = edges.noise?.between[kind][minimum - 1];
  if (!edges.noise || !between) return null;
  return Math.min(1, edges.noise.within[kind][minimum - 1] / between);
}

/** The largest differences first; with a test, only those that passed it. */
export function headlineRegulators(rows: GroupRegulator[], tested: boolean, all: boolean) {
  const shown = all || !tested ? rows : rows.filter(row => row.changed);
  return [...shown].sort((x, y) => y.difference - x.difference);
}

/** Donors whose own difference points the same way as the average. */
export function donorsAgreeing(row: GroupRegulator) {
  return row.donors_a.filter((value, i) => Math.sign(row.donors_b[i] - value) === Math.sign(row.difference)).length;
}

export function formatP(value: number) {
  if (value >= 0.001) return value.toFixed(3);
  const [digits, exponent] = value.toExponential(0).split("e");
  const superscript = [...String(Number(exponent))].map(c => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[Number(c)])).join("");
  return `${digits} × 10${superscript}`;
}

type Cell = string | number | null | undefined;

export function regulatorTable(report: GroupReport): Cell[][] {
  const { group_a: a, group_b: b, design } = report.comparison;
  return [
    ["regulator", `activity_difference (${b} minus ${a})`, "ci95_low", "ci95_high", "p_value", "adjusted_p_value",
      "changed", `own_expression_difference (${b} minus ${a})`, "target_count", "targets",
      ...(design?.donors_a ?? []).map(d => `${a} donor ${d}`), ...(design?.donors_b ?? []).map(d => `${b} donor ${d}`)],
    ...(report.regulators?.rows ?? []).map(row => [
      row.regulator, row.difference, row.low, row.high, row.p_value, row.q_value,
      row.changed === undefined ? "not tested" : row.changed ? "yes" : "no",
      row.expression_difference, row.targets.length, row.targets.map(t => t.gene).join(" "),
      ...row.donors_a, ...row.donors_b,
    ]),
  ];
}

export function edgeTable(report: GroupReport, edges: GroupEdge[], methodName: (id: string) => string): Cell[][] {
  const { group_a: a, group_b: b } = report.comparison;
  const methods = report.edges?.methods ?? [];
  const weak = report.edges?.weak_rank;
  return [
    ["source", "target", "directed", "stronger_in", "agreeing_methods", "methods",
      `correlation in ${a}`, `correlation in ${b}`,
      ...methods.flatMap(m => [`${methodName(m)} rank in ${a}`, `${methodName(m)} rank in ${b}`])],
    ...edges.map(edge => [
      edge.source, edge.target, edge.directed ? "yes" : "no", edge.side === "a" ? a : b,
      edge.methods.length, edge.methods.map(methodName).join("; "), ...edge.correlation,
      ...methods.flatMap(m => (edge.ranks[m] ?? [null, null]).map(rank => rank ?? `>${weak}`)),
    ]),
  ];
}

export function geneTable(report: GroupReport): Cell[][] {
  const { group_a: a, group_b: b, design } = report.comparison;
  return [
    ["gene", "known_regulator", `mean in ${a}`, `mean in ${b}`, `difference (${b} minus ${a})`, "p_value", "adjusted_p_value", "changed",
      ...(design?.donors_a ?? []).map(d => `${a} donor ${d}`), ...(design?.donors_b ?? []).map(d => `${b} donor ${d}`)],
    ...(report.genes?.rows ?? []).map(row => [
      row.gene, row.regulator ? "yes" : "no", row.mean_a, row.mean_b, row.difference, row.p_value, row.q_value,
      row.changed === undefined ? "not tested" : row.changed ? "yes" : "no", ...row.donors_a, ...row.donors_b,
    ]),
  ];
}

export function pathwayTable(report: GroupReport): Cell[][] {
  const { group_a: a, group_b: b } = report.comparison;
  return [
    ["pathway", "source", "id", "genes_higher_in", "genes_higher", "genes_analyzed", "p_value", "adjusted_p_value", "genes", "other_analyzed_genes", "similar_pathways"],
    ...groupPathways(report.pathways).map(row => [
      row.name, PATHWAY_SOURCE_NAMES[row.source], row.id, row.side === "a" ? a : b, row.genes.length, row.size,
      row.p_value, row.q_value, row.genes.join(" "), row.others.join(" "), row.similar.join("; "),
    ]),
  ];
}
