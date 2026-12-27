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
} = require("../app/projects/[projectId]/_lib/regulatoryInsights.ts");

const edge = (source, target, direction = 1) => ({
  source,
  target,
  score: 1,
  direction,
  directionConfidence: 1,
  directionCoverage: 1,
  directed: !!direction,
});

test("orientation turns reversed arrows around, keeps abstentions and merges repeats", () => {
  const edges = orient([edge("B", "A", -1), edge("A", "D", 0), edge("B", "A")]);
  assert.ok(edges.some((e) => e.source === "A" && e.target === "B" && e.direction === 1));
  assert.ok(edges.some((e) => e.source === "A" && e.target === "D" && e.direction === 0));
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
