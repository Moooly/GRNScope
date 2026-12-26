/** Pathway results from the server, for one list of genes. */
export type Pathway = {
  id: string;
  source: "reactome" | "go";
  name: string;
  /** Analyzed genes in this pathway. */
  size: number;
  /** Those that are in the list, and those that are not. */
  genes: string[];
  others: string[];
  p_value: number;
  q_value: number;
  /** Other pathways with nearly the same genes. */
  similar: string[];
};

export type PathwayResult = { available: true; background: number; listed: number; tested: number; pathways: Pathway[] };
export type PathwayUnavailable = { available: false; reason: string; minimum?: number; known?: number };
export type PathwaySources = Record<Pathway["source"], { name: string; version: string; url: string }>;

export function pathwayUnavailable({ reason, minimum, known }: PathwayUnavailable) {
  return reason === "too_few_genes" ? `Pathways need at least ${minimum} known genes. This analysis has ${known}.`
    : reason === "species_missing" ? "Pathways need a species. None was chosen for this project."
    : "Pathways are available for human and mouse only.";
}

export const pathwayUrl = ({ source, id }: Pick<Pathway, "source" | "id">) => source === "reactome"
  ? `https://reactome.org/content/detail/${id}` : `https://amigo.geneontology.org/amigo/term/${id}`;
export const PATHWAY_SOURCE_NAMES = { reactome: "Reactome", go: "Gene Ontology" } as const;
