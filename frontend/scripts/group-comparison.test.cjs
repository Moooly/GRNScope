/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const ts = require("typescript");
const assert = require("node:assert/strict");
const { test } = require("node:test");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const { parseCellLabels, readExpressionCellIds, suggestSelection, summarizeSelection, comparisonPayload } = require("../app/projects/_lib/cellLabels.ts");
const { agreedEdges, defaultAgreement, noiseShare, edgeTable, geneTable, headlineRegulators, formatP, regulatorTable, donorsAgreeing, groupPathways, pathwayTable } = require("../app/projects/[projectId]/_lib/groupComparison.ts");

const { DEMO_DATASETS, demoDatasetFor, demoHref, isDemoId } = require("../app/projects/[projectId]/_lib/demo.ts");

/** 2 groups × 4 donors × 2 cell types, 30 cells each. */
function labelsCsv({ donors = 4, cells = 30 } = {}) {
  const lines = ["barcode,donor_id,condition,cell_type,score"];
  let n = 0;
  for (const condition of ["treated", "control"]) for (let d = 1; d <= donors; d++) for (const type of ["B cell", "T cell"])
    for (let i = 0; i < cells; i++) lines.push(`c${n},${d},${condition},"${type}",${n++ / 7}`);
  return lines.join("\r\n");
}

test("labels suggest a sensible comparison without any typing", () => {
  const { labels, matched } = parseCellLabels(labelsCsv(), null);
  assert.equal(matched, 480);
  assert.deepEqual(labels.columns.map(c => c.name), ["donor_id", "condition", "cell_type"], "measurements are not labels");
  const choice = suggestSelection(labels);
  assert.deepEqual(choice, { groupColumn: "condition", groupA: "control", groupB: "treated", donorColumn: "donor_id", cellTypeColumn: "cell_type", cellType: "B cell" });
  assert.deepEqual(summarizeSelection(labels, choice), { a: { cells: 120, donors: 4 }, b: { cells: 120, donors: 4 }, design: "paired", problem: null });
  assert.equal(JSON.parse(comparisonPayload("csv", { ...choice, donorColumn: "" })).donor_column, null);
});

test("a dropped file is recognized as labels or as the other group's matrix", async () => {
  const { isLabelTable } = require("../app/projects/_lib/cellLabels.ts");
  const own = Array.from({ length: 60 }, (_, i) => `a${i}`);
  const matrix = n => new Blob([["", ...Array.from({ length: n }, (_, i) => `b${i}`)].join(",") + "\n" + ["STAT1", ...Array(n).fill(2)].join(",")]);
  assert.equal(await isLabelTable(new Blob([labelsCsv()]), own), true, "unknown IDs are still labels, so the message is about IDs");
  assert.equal(await isLabelTable(new Blob([["id", ...Array(80).fill("x")].join(",") + "\n" + ["a3", ...Array(80).fill(1)].join(",")]), own), true, "wide metadata");
  assert.equal(await isLabelTable(matrix(80), own), false);
  assert.equal(await isLabelTable(matrix(20), own), false, "a small matrix gets the message about its size");
});

test("too few donors or cells is said before the run starts", () => {
  const { labels } = parseCellLabels(labelsCsv({ donors: 2 }), null);
  assert.equal(summarizeSelection(labels, suggestSelection(labels)).design, "few");
  const small = parseCellLabels(labelsCsv({ donors: 1, cells: 20 }), null).labels;
  assert.match(summarizeSelection(small, suggestSelection(small)).problem, /too few/);
  const choice = { ...suggestSelection(labels), groupB: "control" };
  assert.match(summarizeSelection(labels, choice).problem, /different/);
});

test("cell IDs are matched to the matrix, with a clear message when none fit", () => {
  assert.equal(parseCellLabels(labelsCsv(), ["c1", "c2", "x"]).matched, 2);
  assert.throws(() => parseCellLabels(labelsCsv(), ["AAAC-1"]), /AAAC-1.*c0/);
  assert.throws(() => parseCellLabels(labelsCsv(), ["AAAC-1"], true), /No cell IDs match/);
  assert.equal(parseCellLabels(labelsCsv(), ["c1"], true).matched, 480, "a sample never drops cells");
  assert.throws(() => parseCellLabels("cell,group\na,x\na,y", null), /more than once/);
});

test("only the first line of the matrix is read for cell IDs", async () => {
  assert.deepEqual(await readExpressionCellIds(new Blob(['\uFEFF"","c 1","c2"\r\nG1,0,1\r\n'])), ["c 1", "c2"]);
});

const edge = (source, target, side, methods, ranks) => ({ source, target, directed: false, regulator: source === "A", side, methods, ranks, correlation: [0.05, -0.31] });
const report = {
  comparison: { group_a: "ctrl", group_b: "stim", design: { kind: "paired", testable: true, donors_a: ["1", "2"], donors_b: ["1", "2"] } },
  edges: { methods: ["GENIE3", "PEARSON"], strong_rank: 5, weak_rank: 20, shared: { regulator: [1, 0], all: [1, 0] },
    noise: { within: { regulator: [6, 1], all: [9, 5] }, between: { regulator: [8, 4], all: [12, 4] } },
    changed: [edge("X", "Y", "a", ["GENIE3", "PEARSON"], {}), edge("A", "B", "b", ["GENIE3", "PEARSON"], { GENIE3: [null, 1], PEARSON: [null, 2.5] }), edge("A", "C", "a", ["PEARSON"], { GENIE3: [7, 8], PEARSON: [1, null] })] },
  regulators: { tested: true, too_few_targets: 0, minimum_effect: 0.2, minimum_targets: 5, rows: [
    { regulator: "R1", difference: -1, expression_difference: 0, donors_a: [1, 0], donors_b: [0, 0.5], targets: [{ gene: "T", effect: "up", groups: "a", difference: -1 }], p_value: 0.01, q_value: 0.02, low: -2, high: -0.5, changed: true },
    { regulator: "R2", difference: 0.1, expression_difference: 0, donors_a: [0], donors_b: [0], targets: [], p_value: 0.5, q_value: 0.5, low: -1, high: 1, changed: false },
  ] },
  genes: { tested: true, rows: [{ gene: "A", regulator: true, mean_a: 1, mean_b: 3, difference: 2, donors_a: [1, 1], donors_b: [3, 3], p_value: 0.01, q_value: 0.01, changed: true }] },
};

test("edges are filtered by agreement and regulator, and judged against noise", () => {
  const { edges } = report;
  assert.deepEqual([agreedEdges(edges, 2, false).length, agreedEdges(edges, 2, true).length, agreedEdges(edges, 1, true).length], [1, 2, 3]);
  assert.equal(defaultAgreement(edges, false), 2);
  assert.equal(defaultAgreement({ ...edges, changed: edges.changed.slice(2) }, false), 1);
  assert.deepEqual([noiseShare(edges, 1, false), noiseShare(edges, 2, false), noiseShare(edges, 2, true)], [0.75, 0.25, 1], "never above all of them");
  assert.equal(noiseShare({ ...edges, noise: null }, 1, false), null);
});

test("tables carry group names and never turn a weak rank into a number", () => {
  const [head, , first] = edgeTable(report, report.edges.changed, id => id);
  assert.equal(first[head.indexOf("correlation in stim")], -0.31);
  const [geneHead, gene] = geneTable(report);
  assert.equal(gene.length, geneHead.length);
  assert.equal(gene[geneHead.indexOf("stim donor 2")], 3);
  assert.equal(first[head.indexOf("GENIE3 rank in ctrl")], ">20");
  assert.equal(first[head.indexOf("stronger_in")], "stim");
  const regulators = regulatorTable(report);
  assert.ok(regulators.every(row => row.length === regulators[0].length || row[0] === "R2"));
  assert.deepEqual(headlineRegulators(report.regulators.rows, true, false).map(r => r.regulator), ["R1"]);
  assert.equal(headlineRegulators(report.regulators.rows, true, true).length, 2);
  assert.equal(donorsAgreeing(report.regulators.rows[0]), 1);
  assert.equal(formatP(6.6e-9), "7 × 10⁻⁹");
});

test("the edge figure is repeatable, inside its box, and keeps labels apart", () => {
  const { layoutEdges } = require("../app/projects/[projectId]/_lib/edgeLayout.ts");
  const edges = Array.from({ length: 40 }, (_, i) => ({ source: `TF${i % 7}`, target: `GENE${i}` }));
  const points = [...layoutEdges(edges, 650, 470)];
  assert.deepEqual(points, [...layoutEdges(edges, 650, 470)]);
  assert.ok(points.every(([, p]) => p.x >= 0 && p.x <= 650 && p.y >= 0 && p.y <= 470));
  const overlaps = points.flatMap(([, a], i) => points.slice(i + 1).filter(([, b]) => Math.abs(a.x - b.x) < 30 && Math.abs(a.y - b.y) < 14));
  assert.equal(overlaps.length, 0);
});

test("every demo view opens, in whichever dataset has it", () => {
  const [simulated, interferon] = DEMO_DATASETS;
  assert.ok(isDemoId("demo") && isDemoId("demo-interferon") && !isDemoId("645edf6370e3"));
  assert.equal(demoDatasetFor("demo", "groups"), interferon);
  for (const view of ["trajectory", "benchmark", "perturbation"]) assert.equal(demoDatasetFor("demo-interferon", view), simulated);
  for (const view of ["network", "agreement"]) assert.equal(demoDatasetFor("demo", view), null, "both datasets have it");
  assert.equal(demoDatasetFor("645edf6370e3", "groups"), null, "a user's own project never leads to the demo");
  assert.equal(demoHref(interferon, "groups"), "/projects/demo-interferon?view=differential");
  assert.equal(demoHref(simulated, "benchmark"), "/projects/demo?view=benchmark");
});

test("the two-group sample fills in the whole comparison", () => {
  const read = name => fs.readFileSync(require("node:path").join(__dirname, "../public/samples", name), "utf8");
  const cells = read("sample_group_expression.csv").split("\n", 1)[0].split(",").slice(1);
  const { labels, matched } = parseCellLabels(read("sample_group_labels.csv"), cells);
  assert.equal(matched, 1600);
  const choice = suggestSelection(labels);
  assert.deepEqual([choice.groupA, choice.groupB, choice.donorColumn, choice.cellType], ["Control", "Interferon", "donor", "CD14+ Monocytes"]);
  assert.deepEqual(summarizeSelection(labels, choice), { a: { cells: 800, donors: 8 }, b: { cells: 800, donors: 8 }, design: "paired", problem: null });
});

const files = require("../app/projects/_lib/groupFiles.ts");
const { suggestDetails } = require("../app/projects/_lib/cellLabels.ts");
const RAW = { detectedState: "raw", confidence: "high", reasons: [] };
const groupFile = (over = {}) => ({ file: { name: "x.csv" }, format: "csv", geneCount: 4, cellCount: 60, geneNames: ["A", "B", "C", "D"], detection: RAW, labels: null, ...over });

test("pathways of both groups keep their side, share and table", () => {
  const one = (name, genes, others) => ({ id: name, source: "reactome", name, size: genes.length + others.length, genes, others, p_value: 0.001, q_value: 0.01, similar: ["Other"] });
  const side = (listed, pathways) => ({ available: true, background: 10, listed, tested: 4, pathways });
  const report = {
    comparison: { group_a: "Control", group_b: "Treated" },
    pathways: { available: true, sources: {}, a: side(2, [one("Translation", ["C", "D"], [])]), b: side(6, [one("Interferon", ["A", "B", "E"], ["F"])]) },
  };
  assert.deepEqual(groupPathways(report.pathways).map(row => [row.name, row.side, row.share, row.expected]), [["Interferon", "b", 0.75, 0.6], ["Translation", "a", 1, 0.2]]);
  assert.deepEqual(pathwayTable(report)[1], ["Interferon", "Reactome", "Interferon", "Treated", 3, 4, 0.001, 0.01, "A B E", "F", "Other"]);
  assert.deepEqual(groupPathways({ available: false, reason: "species_missing" }), []);
});

test("group names come from what differs between the two file names", () => {
  assert.deepEqual(files.suggestGroupNames("lung_healthy_counts.csv", "lung_disease_counts.csv"), ["healthy", "disease"]);
  assert.deepEqual(files.suggestGroupNames("a.csv", "a.csv"), ["Group 1", "Group 2"]);
});

test("a project of two files is named after both", () => {
  const name = files.suggestProjectName;
  assert.equal(name("lupus_study.csv"), "lupus_study");
  assert.equal(name("lupus_healthy.csv", "lupus_disease.csv", ["healthy", "disease"]), "lupus");
  assert.equal(name("GSE96583_ctrl_counts.h5ad", "GSE96583_stim_counts.h5ad", ["ctrl", "stim"]), "GSE96583");
  assert.equal(name("control.csv", "interferon.csv", ["control", "interferon"]), "control vs interferon");
  assert.equal(name("control_raw_counts.csv", "ifn_raw_counts.csv", ["control", " IFN "]), "control vs IFN", "words about the file are no name");
  assert.equal(name("control.csv", "ifn.csv", ["control", ""]), "", "wait until both groups have a name");
});

test("two files become one label table, with donors when they are given", () => {
  const ids = [Array.from({ length: 60 }, (_, i) => `AA${i}`), Array.from({ length: 60 }, (_, i) => `AA${i}`)];
  const named = files.distinctCellIds(ids, ["ctl", "ill"]);
  assert.equal(named[1][3], "ill:AA3", "repeated barcodes stay apart");
  const csv = ["cell_id,donor", ...named.flatMap((list, side) => list.slice(0, 57).map((id, i) => `${id},${side}${i % 3}`))].join("\n");
  const labels = files.joinFileLabels(["ctl", "ill"], [60, 60], files.parseLabelsOfFiles(csv, named));
  const choice = suggestDetails(labels, { groupColumn: files.FILE_GROUP_COLUMN, groupA: "ctl", groupB: "ill" });
  assert.equal(choice.donorColumn, "donor");
  assert.deepEqual(summarizeSelection(labels, choice), { a: { cells: 57, donors: 3 }, b: { cells: 57, donors: 3 }, design: "unpaired", problem: null });
  const all = summarizeSelection(labels, { ...choice, donorColumn: "" });
  assert.deepEqual([all.a.cells, all.b.cells], [60, 60], "cells without a label still belong to their group");
  assert.throws(() => files.parseLabelsOfFiles("cell_id,donor\nzz,1", named), /No cell IDs match/);
  const plain = files.joinFileLabels(["ctl", "ill"], [60, 70], [null, null]);
  assert.deepEqual(plain.rows, [[0, 60], [1, 70]]);
  const sent = JSON.parse(files.filesPayload({ ...choice, groupA: "ill", groupB: "ctl" }, false, "csv"));
  assert.deepEqual([sent.source, sent.group_a, sent.first_file, sent.labels], ["files", "ill", "b", "csv"]);
});

test("files that cannot be compared are refused with the reason", () => {
  const check = (second, names = ["ctl", "ill"]) => files.groupFilesProblem(groupFile(), groupFile(second), names);
  assert.equal(check({}), null);
  assert.match(check({ format: "h5ad" }), /same file type/);
  assert.match(check({}, ["ctl", " "]), /Name both/);
  assert.match(check({}, ["ctl", "ctl "]), /different names/);
  assert.match(check({ cellCount: 20 }), /“ill” has too few/);
  assert.match(check({ detection: { ...RAW, detectedState: "log_normalized" } }), /different scales/);
  assert.match(check({ geneNames: ["w", "x", "y", "z"] }), /share only 0 genes/);
  assert.equal(check({ geneNames: null }), null, "unknown gene names are checked on the server");
});
