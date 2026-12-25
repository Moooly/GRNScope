import { detectDelimiter, parseDelimitedLine } from "./matrixStateDetection";

/** Label columns, and how many cells have each combination of labels.
 * A row is one level index per column (-1 = blank) followed by the count. */
export type CellLabels = {
  columns: { name: string; levels: string[] }[];
  rows: number[][];
};

export type ComparisonSelection = {
  groupColumn: string;
  groupA: string;
  groupB: string;
  donorColumn: string;
  cellTypeColumn: string;
  cellType: string;
};

// These limits mirror backend/app/services/group_comparison_service.py.
export const COMPARISON_METHOD_IDS = ["PEARSON", "PPCOR", "PIDC", "GENIE3", "GRNBOOST2"];
export const MIN_GROUP_CELLS = 50;
export const MIN_DONORS = 3;
const MIN_DONOR_CELLS = 10;
const MAX_LEVELS = 200;
export const MAX_LABEL_BYTES = 100 * 1024 * 1024;
const CELL_ID_HEADERS = new Set([
  "", "cell", "cells", "cell_id", "cellid", "cell id", "barcode", "barcodes", "cell_barcode", "index",
]);
const MISSING = new Set(["", "na", "n/a", "nan", "none", "null", "<na>"]);

export const clean = (value: string | undefined) => {
  const text = (value ?? "").trim();
  return MISSING.has(text.toLowerCase()) ? "" : text;
};

/** Cell IDs from the first line of an expression CSV, without reading the rest. */
export async function readExpressionCellIds(file: Blob): Promise<string[]> {
  const decoder = new TextDecoder();
  let text = "";
  const reader = file.stream().getReader();
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    text += decoder.decode(value, { stream: !done });
    if (done) break;
  }
  await reader.cancel();
  const header = text.split("\n", 1)[0].replace(/^\uFEFF/, "").replace(/\r$/, "");
  return parseDelimitedLine(header, detectDelimiter(header)).slice(1).map(cell => cell.trim());
}

/** Tell a table of cell labels from another expression matrix. Labels have one
 * row per cell; a matrix has one column per cell, so it is much wider. */
export async function isLabelTable(file: Blob, expressionCells: string[]): Promise<boolean> {
  const text = (await file.slice(0, 256 * 1024).text()).replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter(line => line.trim()).slice(0, 6);
  if (!lines.length) return true;
  const delimiter = detectDelimiter(lines[0]);
  const width = parseDelimitedLine(lines[0], delimiter).length;
  const known = new Set(expressionCells);
  const rows = lines.slice(1).map(line => parseDelimitedLine(line, delimiter).map(field => field.trim()));
  if (rows.some(row => row.some(field => known.has(field)))) return true;
  const numeric = rows.length > 0 && rows.every(row => row.slice(1).every(field => field !== "" && Number.isFinite(Number(field))));
  return width <= MIN_GROUP_CELLS && !(width > 10 && numeric);
}

/** `expressionCells` are all cells of the matrix, or with `sampled` only some
 * of them, which is enough to notice IDs that never match. */
export function parseCellLabels(text: string, expressionCells: string[] | null, sampled = false) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) throw new Error("This file has no cells. Use a header row, then one row per cell.");
  const delimiter = detectDelimiter(lines[0]);
  const header = parseDelimitedLine(lines[0], delimiter).map(name => name.trim());
  if (header.length < 2) throw new Error("This file needs a cell ID column and at least one label column.");
  const idColumn = Math.max(0, header.findIndex(name => CELL_ID_HEADERS.has(name.toLowerCase())));
  const known = expressionCells ? new Set(expressionCells) : null;
  const seen = new Set<string>();
  const cells: string[][] = [];
  let knownMatches = 0;
  let example = "";
  for (const line of lines.slice(1)) {
    const fields = parseDelimitedLine(line, delimiter);
    const id = fields[idColumn]?.trim() ?? "";
    example ||= id;
    if (seen.has(id)) throw new Error(`Cell ${id} is listed more than once. Use one row per cell.`);
    seen.add(id);
    if (known?.has(id)) knownMatches += 1;
    if (sampled || !known || known.has(id)) cells.push(fields.map(clean));
  }
  if (known?.size && !knownMatches) {
    throw new Error(`No cell IDs match your matrix. The matrix has IDs like ${expressionCells![0]}; this file has ${example}.`);
  }
  const columns = header.flatMap((name, index) => {
    if (index === idColumn || !name) return [];
    const levels = [...new Set(cells.map(row => row[index] ?? ""))].filter(Boolean);
    if (!levels.length || levels.length > MAX_LEVELS) return [];
    return [{ name, index, levels: levels.sort((a, b) => a.localeCompare(b, "en", { numeric: true })) }];
  });
  if (!columns.length) throw new Error("No usable label column was found. Each label must be shared by many cells.");
  const codes = columns.map(column => new Map(column.levels.map((level, index) => [level, index])));
  const counts = new Map<string, number>();
  for (const row of cells) {
    const key = columns.map((column, i) => codes[i].get(row[column.index] ?? "") ?? -1).join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const labels: CellLabels = {
    columns: columns.map(({ name, levels }) => ({ name, levels })),
    rows: [...counts].map(([key, count]) => [...key.split(",").map(Number), count]),
  };
  return { labels, matched: cells.length };
}

export async function readCellLabels(file: File, expression: File | null, cellIdSample: string[] | null) {
  if (!/\.csv$/i.test(file.name)) throw new Error("Choose a CSV file.");
  if (file.size > MAX_LABEL_BYTES) throw new Error("This file is larger than 100 MB. Keep only the label columns.");
  const cells = expression && /\.csv$/i.test(expression.name) ? await readExpressionCellIds(expression) : null;
  return parseCellLabels(await file.text(), cells ?? cellIdSample, !cells);
}

const GROUP_NAMES = /^(group|condition|disease|status|treat|stim|genotype|phenotype|diagnosis|case|outcome)/i;
const DONOR_NAMES = /(donor|patient|subject|individual|participant|animal|mouse|replicate)|^(ind|sample)(_?id)?$/i;
const CELL_TYPE_NAMES = /(cell.?type|cluster|annotation|leiden|louvain|celltype)|^(cell|type)$/i;
const REFERENCE_LEVELS = /^(ctrl|control|healthy|normal|wt|wild|untreated|unstim|vehicle|baseline|reference|before|0$)/i;

/** The control group goes first, so "higher" always means higher than control. */
export function orderedPair(levels: string[]): [string, string] {
  const reference = levels.find(level => REFERENCE_LEVELS.test(level)) ?? levels[0] ?? "";
  return [reference, levels.find(level => level !== reference) ?? ""];
}

export function suggestSelection(labels: CellLabels): ComparisonSelection {
  const several = labels.columns.filter(column => column.levels.length >= 2);
  const plain = several.filter(column => !DONOR_NAMES.test(column.name) && !CELL_TYPE_NAMES.test(column.name));
  const group = plain.find(column => GROUP_NAMES.test(column.name))
    ?? plain.find(column => column.levels.length === 2)
    ?? several.find(column => CELL_TYPE_NAMES.test(column.name))
    ?? several[0];
  const [groupA, groupB] = orderedPair(group?.levels ?? []);
  return suggestDetails(labels, { groupColumn: group?.name ?? "", groupA, groupB });
}

/** Fill in the donor column and the cell type for groups that are already known. */
export function suggestDetails(labels: CellLabels, groups: Pick<ComparisonSelection, "groupColumn" | "groupA" | "groupB">): ComparisonSelection {
  const group = labels.columns.find(column => column.name === groups.groupColumn);
  const donor = labels.columns.find(column => column !== group && DONOR_NAMES.test(column.name));
  const selection = { ...groups, donorColumn: donor?.name ?? "", cellTypeColumn: "", cellType: "" };
  // Comparing mixed cell types mostly finds differences in cell mixture, so
  // start from the type with the most cells in the smaller group.
  const type = labels.columns.find(column =>
    column !== group && column !== donor && CELL_TYPE_NAMES.test(column.name));
  if (type) {
    const best = type.levels.map(level => {
      const { a, b } = summarizeSelection(labels, { ...selection, cellTypeColumn: type.name, cellType: level });
      return { level, cells: Math.min(a.cells, b.cells) };
    }).sort((x, y) => y.cells - x.cells)[0];
    if (best.cells >= MIN_GROUP_CELLS) return { ...selection, cellTypeColumn: type.name, cellType: best.level };
  }
  return selection;
}

export type SelectionSummary = {
  a: { cells: number; donors: number };
  b: { cells: number; donors: number };
  design: "paired" | "unpaired" | "few" | "none";
  problem: string | null;
};

export function summarizeSelection(labels: CellLabels, choice: ComparisonSelection): SelectionSummary {
  const at = (name: string) => labels.columns.findIndex(column => column.name === name);
  const level = (column: number, code: number) => labels.columns[column]?.levels[code] ?? "";
  const [group, donor, type] = [at(choice.groupColumn), at(choice.donorColumn), at(choice.cellTypeColumn)];
  const cells = { a: 0, b: 0 };
  const donors = { a: new Map<string, number>(), b: new Map<string, number>() };
  for (const row of labels.rows) {
    const name = level(group, row[group]);
    const side = !name ? null : name === choice.groupA ? "a" : name === choice.groupB ? "b" : null;
    if (!side || (type >= 0 && level(type, row[type]) !== choice.cellType)) continue;
    const who = level(donor, row[donor]);
    if (donor >= 0 && !who) continue;
    const count = row[row.length - 1];
    cells[side] += count;
    if (who) donors[side].set(who, (donors[side].get(who) ?? 0) + count);
  }
  const kept = (side: "a" | "b") => [...donors[side]].filter(([, n]) => n >= MIN_DONOR_CELLS).map(([name]) => name);
  const [inA, inB] = [kept("a"), kept("b")];
  const shared = inA.filter(name => inB.includes(name)).length;
  const design = donor < 0 ? "none"
    : shared >= MIN_DONORS ? "paired"
    : Math.min(inA.length, inB.length) - shared >= MIN_DONORS ? "unpaired" : "few";
  const small = !choice.groupA || !choice.groupB ? null
    : cells.a < MIN_GROUP_CELLS ? choice.groupA : cells.b < MIN_GROUP_CELLS ? choice.groupB : null;
  return {
    a: { cells: cells.a, donors: inA.length }, b: { cells: cells.b, donors: inB.length }, design,
    problem: !choice.groupA || !choice.groupB ? "Choose two groups to compare."
      : choice.groupA === choice.groupB ? "Choose two different groups."
      : small ? `“${small}” has too few of these cells. Each group needs at least ${MIN_GROUP_CELLS}.` : null,
  };
}

export function comparisonPayload(source: "csv" | "h5ad", choice: ComparisonSelection) {
  return JSON.stringify({
    source, group_column: choice.groupColumn, group_a: choice.groupA, group_b: choice.groupB,
    donor_column: choice.donorColumn || null,
    cell_type_column: choice.cellTypeColumn || null, cell_type: choice.cellType || null,
  });
}

export const LABELS_EXAMPLE = `cell_id,group,donor,cell_type
AAACCTG-1,healthy,donor_1,T cell
AAACGGG-1,healthy,donor_2,T cell
AAAGATG-1,disease,donor_3,T cell
AAAGCAA-1,disease,donor_4,B cell
`;
