import type { NetworkEdge } from "../networkGraphTypes";
import { hasDirection } from "../networkVisualEncoding";

/** Literature-reported links: how one inferred edge compares with the bundled
 * database. A missing report is never evidence against an edge, so "not found"
 * and "can't check" stay separate everywhere. */
export type LiteratureTier = "stronger" | "limited";
export type LiteratureSign = "activation" | "repression" | "mixed" | "unknown";
export type LiteratureDatabase = { name: string; version: string; released: string; url: string };
/** Where non-human genes were matched to the human ones the evidence uses. */
export type LiteratureOrthologs = { name: string; species: string; released: string; url: string };
type LinkTuple = [regulator: string, target: string, tier: LiteratureTier, sign: LiteratureSign, family: boolean, papers: number, pmids: string[], sources: string[]];
export type LiteraturePayload =
  | { available: false; reason: "species_missing" | "species_unsupported" | "genes_unavailable" }
  | { available: true; database: LiteratureDatabase; orthologs?: LiteratureOrthologs | null; unmatched?: string[]; gene_count: number; genes: Record<string, string>; regulators: string[]; links: LinkTuple[] };

export type LiteratureReport = { regulator: string; target: string; /** Matched human genes; null when the project is human. */ human: { regulator: string; target: string } | null; tier: LiteratureTier; sign: LiteratureSign; family: boolean; papers: number; pmids: string[]; sources: string[] };
export type LiteratureStatus = LiteratureTier | "absent" | "unchecked";
export type LiteratureResult = {
  status: LiteratureStatus;
  /** Reports for this edge, one per direction that was checked. */
  reports: LiteratureReport[];
  /** Why an edge can't be checked. */
  why: string | null;
  /** The other direction of a resolved edge, when it is reported. */
  reverse: LiteratureReport | null;
  /** The inferred sign contradicts a clearly reported one. */
  opposite: boolean;
  /** Chance that a random target of the same regulator is reported (stronger). */
  expected: number;
  /** Matched human genes of the edge, for exports; null when the project is human. */
  human: string | null;
};
export type LiteratureIndex = { database: LiteratureDatabase; orthologs: LiteratureOrthologs | null; matched: number; geneCount: number; lookup: (edge: LiteratureEdge) => LiteratureResult };
type LiteratureEdge = Pick<NetworkEdge, "source" | "target" | "sign" | "direction" | "directionConfidence" | "directionCoverage">;

export const LITERATURE_LABELS: Record<LiteratureStatus, string> = { stronger: "Reported", limited: "Limited", absent: "Not found", unchecked: "Can’t check" };
export const LITERATURE_HELP: Record<LiteratureStatus, string> = {
  stronger: "Reported by a curated source or at least two papers",
  limited: "Found by text mining in a single paper",
  absent: "The regulator is in the database, but this edge is not",
  unchecked: "The database does not cover this regulator, or the gene name was not recognized",
};
export const LITERATURE_UNAVAILABLE = {
  species_missing: "Literature check: needs a human or mouse project. No species is recorded for this one.",
  species_unsupported: "Literature check: available for human and mouse projects.",
  genes_unavailable: "Literature check: this project’s gene list could not be read.",
} as const;

const RANK: Record<LiteratureStatus, number> = { stronger: 3, limited: 2, absent: 1, unchecked: 0 };
export const literatureRank = (result: LiteratureResult) => RANK[result.status];

export function buildLiteratureIndex(payload: LiteraturePayload | null | undefined): LiteratureIndex | null {
  if (!payload?.available) return null;
  const symbols = new Map(Object.entries(payload.genes));
  const orthologs = payload.orthologs ?? null;
  const unmatched = new Set(payload.unmatched);
  const covered = new Set(payload.regulators);
  const links = new Map<string, LinkTuple>();
  const strong = new Map<string, number>();
  for (const link of payload.links) {
    links.set(`${link[0]}\t${link[1]}`, link);
    if (link[2] === "stronger") strong.set(link[0], (strong.get(link[0]) ?? 0) + 1);
  }
  const others = Math.max(1, new Set(symbols.values()).size - 1);

  const lookup = (edge: LiteratureEdge): LiteratureResult => {
    const directed = hasDirection(edge);
    const [from, to] = directed && edge.direction === -1 ? [edge.target, edge.source] : [edge.source, edge.target];
    const a = symbols.get(from), b = symbols.get(to);
    const human = orthologs ? `${a ?? "?"}${directed ? "->" : "--"}${b ?? "?"}` : null;
    const none = (why: string): LiteratureResult => ({ status: "unchecked", why, reports: [], reverse: null, opposite: false, expected: 0, human });
    if (!a || !b) {
      const missing = !a ? from : to;
      return none(unmatched.has(missing) ? `${missing} has no single clear human match.` : `${missing} was not recognized as a gene name.`);
    }
    if (a === b) return none(`${from} and ${to} are the same gene.`);
    const report = (regulator: string, target: string, x: string, y: string): LiteratureReport | null => {
      const link = links.get(`${x}\t${y}`);
      return link ? { regulator, target, human: orthologs ? { regulator: x, target: y } : null, tier: link[2], sign: link[3], family: link[4], papers: link[5], pmids: link[6], sources: link[7] } : null;
    };
    const forward = report(from, to, a, b), backward = report(to, from, b, a);
    // An edge without a resolved direction is checked both ways.
    const reports = (directed ? [forward] : [forward, backward]).filter((r): r is LiteratureReport => r !== null)
      .sort((x, y) => RANK[y.tier] - RANK[x.tier] || y.papers - x.papers);
    const checked = directed ? [a] : [a, b];
    const usable = checked.filter(symbol => covered.has(symbol));
    const status: LiteratureStatus = reports.length ? reports[0].tier : usable.length ? "absent" : "unchecked";
    const inferred = edge.sign === 1 ? "activation" : edge.sign === -1 ? "repression" : null;
    const explicit = reports.filter(r => r.sign === "activation" || r.sign === "repression");
    return {
      status, why: status === "unchecked" ? `The database has no data on ${directed ? from : `${from} or ${to}`} as a regulator.` : null,
      reports, reverse: directed ? backward : null,
      opposite: inferred !== null && reports.length > 0 && explicit.length === reports.length && explicit.every(r => r.sign !== inferred),
      expected: 1 - usable.reduce((miss, symbol) => miss * (1 - (strong.get(symbol) ?? 0) / others), 1),
      human,
    };
  };
  return { database: payload.database, orthologs, matched: symbols.size, geneCount: payload.gene_count, lookup };
}

export type LiteratureSummary = Record<LiteratureStatus, number> & { checkable: number; expected: number };
export function summarizeLiterature(results: Iterable<LiteratureResult>): LiteratureSummary {
  const summary: LiteratureSummary = { stronger: 0, limited: 0, absent: 0, unchecked: 0, checkable: 0, expected: 0 };
  for (const result of results) {
    summary[result.status]++;
    if (result.status !== "unchecked") { summary.checkable++; summary.expected += result.expected; }
  }
  return summary;
}

export function literatureSentence(summary: LiteratureSummary) {
  if (!summary.checkable) return "None of these edges can be checked against the literature.";
  const expected = summary.expected < 1 ? "fewer than 1" : `about ${Math.round(summary.expected).toLocaleString()}`;
  return `Reported in the literature: ${summary.stronger.toLocaleString()} of ${summary.checkable.toLocaleString()} checkable ${summary.checkable === 1 ? "edge" : "edges"} (${expected} expected by chance).`;
}

export type LiteratureFilter = "all" | LiteratureStatus;

export const LITERATURE_HEAD = ["literature", "literature_effect", "literature_direction", "literature_papers", "literature_pmids", "literature_sources"];
/** Export columns. Projects matched through human genes get one more. */
export const literatureHead = (index: Pick<LiteratureIndex, "orthologs">) => index.orthologs ? [...LITERATURE_HEAD, "literature_human_genes"] : LITERATURE_HEAD;
export function literatureCells(result: LiteratureResult): (string | number)[] {
  const status = { stronger: "reported", limited: "reported_limited", absent: "not_found", unchecked: "not_checkable" }[result.status];
  const best = result.reports[0];
  const human = result.human === null ? [] : [result.human];
  if (!best) return [status, "", "", "", "", "", ...human];
  return [status, best.sign, result.reports.map(r => `${r.regulator}->${r.target}`).join("; "), best.papers, best.pmids.join("; "), best.sources.join("; "), ...human];
}
export const literatureCitation = ({ database, orthologs }: Pick<LiteratureIndex, "database" | "orthologs">) => `${database.name} v${database.version} (${database.released}), ${database.url}`
  + (orthologs ? `; ${orthologs.species} genes matched to human genes with ${orthologs.name} (${orthologs.released}), ${orthologs.url}` : "");

/** One PubMed page listing the stored papers of a report, with their titles. */
export function pubmedLink(report: Pick<LiteratureReport, "pmids" | "papers">) {
  const shown = report.pmids.length;
  if (!shown) return null;
  if (shown === 1 && report.papers === 1) return { url: `https://pubmed.ncbi.nlm.nih.gov/${report.pmids[0]}/`, label: "View the paper on PubMed" };
  return {
    url: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(report.pmids.map(pmid => `${pmid}[uid]`).join(" OR "))}`,
    label: report.papers > shown ? `View ${shown} of ${report.papers.toLocaleString()} papers on PubMed` : `View ${shown} papers on PubMed`,
  };
}
