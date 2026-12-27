import { clean, MIN_GROUP_CELLS, parseCellLabels, type CellLabels, type ComparisonSelection } from "./cellLabels";
import type { MatrixStateDetection } from "./matrixStateDetection";

/** One group per expression file. The first is the project's main matrix. */
export type GroupFile = {
  file: File;
  format: "csv" | "h5ad";
  geneCount: number;
  cellCount: number;
  /** All gene names, or null when only some of them are known. */
  geneNames: string[] | null;
  detection: MatrixStateDetection | null;
  /** Labels that came with an AnnData file. */
  labels: CellLabels | null;
};

// These mirror backend/app/services/group_comparison_service.py.
export const FILE_GROUP_COLUMN = "__file__";
const MIN_SHARED_GENES = 0.2;
const SCALES = { raw: "raw counts", normalized: "normalized", log_normalized: "log-normalized" } as const;

const baseName = (file: string) => file.replace(/\.(csv|h5ad)$/i, "").trim();

/** The words of each file name, split by whether the other one has them too. */
function compareWords(first: string, second: string) {
  const words = [first, second].map(name => baseName(name).split(/[\s_.-]+/).filter(Boolean));
  const sets = words.map(list => new Set(list.map(word => word.toLowerCase())));
  return {
    own: words.map((list, i) => list.filter(word => !sets[1 - i].has(word.toLowerCase()))),
    shared: words[0].filter(word => sets[1].has(word.toLowerCase())),
  };
}

/** "study_healthy.csv" and "study_disease.csv" become "healthy" and "disease". */
export function suggestGroupNames(first: string, second: string): [string, string] {
  const [a, b] = compareWords(first, second).own.map(list => list.join(" ").slice(0, 40));
  return [a || "Group 1", b || "Group 2"];
}

// These say what a file holds, not what was studied.
const FILE_WORDS = /^(\d+|counts?|expression|expr|matrix|data|dataset|raw|norm|normalized|normalised|log|log1p|umi|cells?|genes?|filtered|final|sc|scrna|scrnaseq|rna|rnaseq|seq)$/i;

/** One name for the project: what both files share, or else both groups.
 * Empty while a group has no name. */
export function suggestProjectName(first: string, second?: string, groups?: [string, string]): string {
  if (!second || !groups) return baseName(first);
  const shared = compareWords(first, second).shared.filter(word => !FILE_WORDS.test(word));
  if (shared.length) return shared.join(" ");
  return groups.every(name => name.trim()) ? `${groups[0].trim()} vs ${groups[1].trim()}` : "";
}

/** Cell IDs as the server will name them: repeated barcodes get the group's name. */
export function distinctCellIds(ids: [string[], string[]], names: [string, string]): [string[], string[]] {
  const seen = new Set(ids[0]);
  if (!ids[1].some(id => seen.has(id))) return ids;
  return [ids[0].map(id => `${names[0]}:${id}`), ids[1].map(id => `${names[1]}:${id}`)];
}

/** Read one label file for both groups. */
export function parseLabelsOfFiles(text: string, ids: [string[], string[]]): [CellLabels | null, CellLabels | null] {
  parseCellLabels(text, [...ids[0], ...ids[1]]); // Reports a file that matches neither group.
  return ids.map(own => {
    try {
      return parseCellLabels(text, own).labels;
    } catch {
      return null;
    }
  }) as [CellLabels | null, CellLabels | null];
}

/** The labels of both files as one table, with the file as the group column. */
export function joinFileLabels(names: [string, string], counts: [number, number], parts: [CellLabels | null, CellLabels | null]): CellLabels {
  const shared = parts[0] && parts[1]
    ? parts[0].columns.filter(column => parts[1]!.columns.some(other => other.name === column.name)) : [];
  const levels = shared.map(column => [...new Set(parts.flatMap(part => part!.columns.find(other => other.name === column.name)!.levels))]
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  const rows = parts.flatMap((part, side) => {
    const own = (shared.length ? part!.rows : []).map(row => [side, ...shared.map((column, i) => {
      const at = part!.columns.findIndex(other => other.name === column.name);
      return row[at] < 0 ? -1 : levels[i].indexOf(part!.columns[at].levels[row[at]]);
    }), row[row.length - 1]]);
    // Cells without any label still belong to their group.
    const rest = counts[side] - own.reduce((sum, row) => sum + row[row.length - 1], 0);
    return rest > 0 ? [...own, [side, ...shared.map(() => -1), rest]] : own;
  });
  return { columns: [{ name: FILE_GROUP_COLUMN, levels: names }, ...shared.map((column, i) => ({ name: column.name, levels: levels[i] }))], rows };
}

export function sharedGeneCount(first: GroupFile, second: GroupFile): number | null {
  if (!first.geneNames || !second.geneNames) return null;
  const known = new Set(first.geneNames);
  return new Set(second.geneNames.filter(gene => known.has(gene))).size;
}

/** What stops these two files from being compared, if anything. */
export function groupFilesProblem(first: GroupFile, second: GroupFile, names: [string, string], shared = sharedGeneCount(first, second)): string | null {
  if (first.format !== second.format) return `Use the same file type for both groups. Your first file is ${first.format === "csv" ? "a CSV" : "AnnData"}.`;
  if (names.some(name => !clean(name))) return "Name both groups.";
  if (names[0].trim() === names[1].trim()) return "Give the two groups different names.";
  const small = [first, second].findIndex(file => file.cellCount < MIN_GROUP_CELLS);
  if (small >= 0) return `“${names[small]}” has too few cells. Each group needs at least ${MIN_GROUP_CELLS}.`;
  const [a, b] = [first, second].map(({ detection }) => detection && detection.confidence !== "low" ? detection.detectedState : null);
  if (a && b && a !== b) return `The files use different scales: “${names[0]}” looks ${SCALES[a]} and “${names[1]}” looks ${SCALES[b]}. Prepare both the same way.`;
  if (shared !== null && shared < Math.max(2, MIN_SHARED_GENES * Math.min(first.geneCount, second.geneCount))) {
    return `The files share only ${shared.toLocaleString()} ${shared === 1 ? "gene" : "genes"}. Use the same kind of gene names in both.`;
  }
  return null;
}

export function filesPayload(choice: ComparisonSelection, firstIsReference: boolean, labels: "csv" | "h5ad" | null) {
  return JSON.stringify({
    source: "files", group_a: choice.groupA, group_b: choice.groupB, first_file: firstIsReference ? "a" : "b", labels,
    donor_column: choice.donorColumn || null,
    cell_type_column: choice.cellTypeColumn || null, cell_type: choice.cellType || null,
  });
}
