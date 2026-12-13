/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test harness compiles the pure TypeScript module. */
const fs = require("node:fs");
const ts = require("typescript");
const assert = require("node:assert/strict");
const { test } = require("node:test");

require.extensions[".ts"] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
const {
  architecture,
  orient,
  commonRegulators,
  shortestPath,
  robustness,
  retention,
} = require("../app/projects/[projectId]/_lib/regulatoryInsights.ts");
const path = require("node:path");

const edge = (source, target, direction = 1) => ({
  source,
  target,
  score: 1,
  direction,
  directionConfidence: 1,
  directionCoverage: 1,
  directed: !!direction,
});

test("demo predictions reproduce independently checked omission ranks", () => {
  const root = path.resolve(__dirname, "../../backend/data/demo_project/results");
  const input = [
    "GENIE3",
    "GRISLI",
    "GRNBOOST2",
    "GRNVBEM",
    "LEAP",
    "SCODE",
    "SCRIBE",
    "SINCERITIES",
    "SINGE",
  ].map((id) => ({ id, edges: JSON.parse(fs.readFileSync(path.join(root, id + ".json"), "utf8")).top_edges }));
  const report = robustness(input);
  assert.equal(report.total, 342);
  assert.equal(retention(report.rows, 20).stable, 12);
  assert.equal(retention(report.rows, 50).stable, 34);
  assert.deepEqual(report.rows[18], {
    source: "FOXL2",
    target: "CTNNB1",
    rank: 19,
    ranks: [24, 25, 25, 26, 10, 30, 25, 2, 33],
  });
});

test("zero-weight, missing and single-method predictions stay distinct", () => {
  const report = robustness([
    { id: "a", edges: [edge("A", "B"), edge("A", "A")] },
    { id: "b", edges: [edge("B", "C"), edge("B", "C")] },
    { id: "c", edges: [edge("C", "A")] },
    { id: "d", edges: [{ ...edge("D", "E"), score: 0 }] },
  ]);
  assert.equal(report.methods.length, 3);
  assert.equal(report.rows.length, 3);
  assert.deepEqual(
    report.rows.map((e) => e.ranks[e.rank - 1]),
    [null, null, null],
  );
  assert.deepEqual(retention(report.rows, 3), { stable: 0, lost: [1, 1, 1] });
});

test("directed paths, reversed arrows and shared regulators respect abstentions", () => {
  const edges = orient([
    edge("B", "A", -1),
    edge("B", "C"),
    edge("C", "D"),
    edge("A", "D", 0),
    edge("A", "F"),
    edge("B", "A"),
  ]);
  assert.equal(shortestPath(edges, "A", "D").length, 3);
  assert.deepEqual(shortestPath(edges, "D", "A"), []);
  const result = commonRegulators(edges, ["B", "F", "D"]);
  assert.equal(result[0].gene, "A");
  assert.deepEqual([...result[0].hits.keys()], ["B", "F"]);
});

test("architecture distinguishes a directed cycle, a feed-forward motif and a mutual pair", () => {
  const cycle = architecture([edge("A", "B"), edge("B", "C"), edge("C", "A")]);
  assert.deepEqual(cycle.motifs, { feedback: 1, feedforward: 0, mutual: 0 });
  const feed = architecture([edge("A", "B"), edge("B", "C"), edge("A", "C"), edge("X", "Y"), edge("Y", "X")]);
  assert.deepEqual(feed.motifs, { feedback: 0, feedforward: 1, mutual: 1 });
  assert.equal(feed.groups, 2);
  assert.equal(feed.density, 0.4);
  assert.ok(Math.abs(feed.nodes.reduce((s, n) => s + n.pageRank, 0) - 1) < 1e-8);
});

test("simple undirected path has one bridge and no directed motifs", () => {
  const links = [edge("A", "B", 0), edge("B", "C", 0)];
  const graph = architecture(links);
  assert.deepEqual(
    graph.nodes.map((n) => n.between),
    [0, 1, 0],
  );
  assert.ok(graph.nodes.every((n) => !n.incoming && !n.outgoing && !n.motifs));
  assert.deepEqual(architecture(links), graph);
});
