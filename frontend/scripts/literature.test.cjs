/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const ts = require("typescript");
const assert = require("node:assert/strict");
const { test } = require("node:test");
require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, filename);
const base = "../app/projects/[projectId]/_components/network/";
const { buildLiteratureIndex, summarizeLiterature, literatureSentence, literatureCells, literatureHead, literatureCitation, pubmedLink, LITERATURE_HEAD } = require(base + "literature.ts");
const { predictionStrength } = require(base + "encoding.ts");
const { linksCsv } = require(base + "paperData.ts");

const payload = {
  available: true, database: { name: "CollecTRI2", version: "2.0", released: "2026-12-10", url: "https://example.org" },
  gene_count: 7, genes: { A: "A", B: "B", ENSG1: "C", D: "D", E: "E", E2: "E" }, regulators: ["A", "B"],
  links: [
    ["A", "C", "stronger", "activation", false, 9, ["1", "2"], ["TRRUST"]],
    ["A", "D", "limited", "unknown", false, 1, ["3"], ["ExTRI2"]],
    ["B", "A", "stronger", "mixed", true, 2, ["4"], ["ExTRI2"]],
  ],
};
const index = buildLiteratureIndex(payload);
const edge = (source, target, direction = 1, sign = 0) => ({ source, target, direction, directionConfidence: direction ? 1 : null, directionCoverage: direction ? 1 : 0, sign });

test("statuses keep 'not found' apart from 'can't check'", () => {
  assert.equal(index.lookup(edge("A", "ENSG1")).status, "stronger", "project labels resolve to symbols");
  assert.equal(index.lookup(edge("A", "D")).status, "limited");
  assert.equal(index.lookup(edge("A", "B")).status, "absent");
  assert.equal(index.lookup(edge("D", "A")).status, "unchecked", "D is not a covered regulator");
  assert.equal(index.lookup(edge("A", "UNKNOWN")).status, "unchecked");
  assert.equal(index.lookup(edge("E", "E2")).status, "unchecked", "two labels of one gene");
});

test("direction: resolved edges are checked one way, unresolved both ways", () => {
  const wrongWay = index.lookup(edge("A", "B"));
  assert.equal(wrongWay.reverse.regulator, "B");
  assert.equal(index.lookup(edge("A", "B", -1)).status, "stronger", "direction -1 means target regulates source");
  const open = index.lookup(edge("ENSG1", "A", 0));
  assert.equal(open.status, "stronger");
  assert.deepEqual([open.reports[0].regulator, open.reports[0].target], ["A", "ENSG1"]);
});

test("an opposite effect needs both signs to be explicit", () => {
  assert.equal(index.lookup(edge("A", "ENSG1", 1, -1)).opposite, true);
  assert.equal(index.lookup(edge("A", "ENSG1", 1, 1)).opposite, false);
  assert.equal(index.lookup(edge("A", "ENSG1", 1, 0)).opposite, false);
  assert.equal(index.lookup(edge("B", "A", 1, -1)).opposite, false, "mixed literature");
  assert.equal(index.lookup(edge("A", "D", 1, -1)).opposite, false, "unknown literature sign");
});

test("the summary counts stronger reports against the chance rate", () => {
  const results = [edge("A", "ENSG1"), edge("A", "D"), edge("A", "B"), edge("D", "A")].map(index.lookup);
  const summary = summarizeLiterature(results);
  assert.deepEqual([summary.stronger, summary.limited, summary.absent, summary.unchecked, summary.checkable], [1, 1, 1, 1, 3]);
  // A has one stronger target among its four possible ones; three edges from A.
  assert.ok(Math.abs(summary.expected - 0.75) < 1e-9);
  assert.equal(literatureSentence(summary), "Reported in the literature: 1 of 3 checkable edges (fewer than 1 expected by chance).");
  assert.match(literatureSentence(summarizeLiterature([])), /None of these edges/);
});

test("unavailable payloads give no index, and exports add columns only with one", () => {
  assert.equal(buildLiteratureIndex({ available: false, reason: "species_missing" }), null);
  assert.equal(buildLiteratureIndex(null), null);
  const full = { ...edge("A", "ENSG1"), key: "1", score: 1, confidence: 1, count: 1, supportingAlgorithms: ["PIDC"] };
  assert.ok(!linksCsv([full]).includes("literature"));
  const [head, row] = linksCsv([full], index).trim().split("\n");
  assert.ok(head.endsWith(LITERATURE_HEAD.join(",")));
  assert.ok(row.endsWith("reported,activation,A->ENSG1,9,1; 2,TRRUST"));
  assert.equal(literatureCells(index.lookup(full)).length, LITERATURE_HEAD.length);
});

test("prediction wording follows the confidence bands", () => {
  const strength = (confidence, bootstrapVerified = true) => predictionStrength({ confidence, bootstrapVerified });
  assert.deepEqual([0.8, 0.79, 0.5, 0.49].map(v => strength(v)), ["Strong", "Moderate", "Moderate", "Weak"]);
  assert.equal(strength(1, false), null, "never call an unchecked edge strong");
});

test("the PubMed link says how many of the papers it opens", () => {
  assert.equal(pubmedLink({ pmids: ["7"], papers: 1 }).url, "https://pubmed.ncbi.nlm.nih.gov/7/");
  assert.equal(pubmedLink({ pmids: ["1", "2"], papers: 2 }).label, "View 2 papers on PubMed");
  assert.equal(pubmedLink({ pmids: ["1", "2"], papers: 11 }).label, "View 2 of 11 papers on PubMed");
  assert.equal(pubmedLink({ pmids: [], papers: 0 }), null);
});

test("mouse projects name the matched human genes and never guess one", () => {
  const mouse = buildLiteratureIndex({
    ...payload, orthologs: { name: "MGI", species: "mouse", released: "2026-12-21", url: "https://example.org/mgi" },
    genes: { Trp53: "A", Cdkn1a: "C" }, unmatched: ["Ins2"],
  });
  const hit = mouse.lookup(edge("Trp53", "Cdkn1a"));
  assert.equal(hit.status, "stronger");
  assert.deepEqual([hit.reports[0].regulator, hit.reports[0].human.regulator, hit.reports[0].human.target], ["Trp53", "A", "C"]);
  assert.equal(mouse.lookup(edge("Trp53", "Ins2")).why, "Ins2 has no single clear human match.");
  assert.equal(mouse.lookup(edge("Trp53", "Nope")).why, "Nope was not recognized as a gene name.");
  for (const target of ["Cdkn1a", "Ins2"]) assert.equal(literatureCells(mouse.lookup(edge("Trp53", target))).length, literatureHead(mouse).length);
  assert.equal(literatureCells(mouse.lookup(edge("Trp53", "Ins2"))).at(-1), "A->?");
  assert.match(literatureCitation(mouse), /MGI \(2026-12-21\)/);
  assert.deepEqual(literatureHead(index), LITERATURE_HEAD, "human exports are unchanged");
  assert.equal(index.lookup(edge("A", "ENSG1")).reports[0].human, null);
});
