/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test harness installs a local TypeScript loader. */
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

const base = "../app/projects/[projectId]/_components/";
const {
  edgeMetric,
  metricWidth,
  percent,
  relationshipLabel,
  hasDirection,
} = require(base + "networkVisualEncoding.ts");
const {
  buildHierarchicalPositions,
  buildCircularPositions,
  buildConcentricPositions,
} = require(base + "networkGraphLayouts.ts");

const node = (id, isTF = false) => ({
  id,
  isTF,
  degree: 2,
  inDegree: 1,
  outDegree: 1,
});
const edge = (overrides = {}) => ({
  key: "A-B",
  source: "A",
  target: "B",
  score: 0.8,
  confidence: 0.6,
  bootstrapVerified: true,
  count: 2,
  rank: 1,
  supportingAlgorithms: ["one", "two"],
  direction: 1,
  directionConfidence: 0.7,
  directionCoverage: 1,
  sign: 1,
  signConfidence: 0.8,
  signCoverage: 0.6,
  ...overrides,
});

test("missing and legacy confidence never masquerade as zero confidence", () => {
  assert.equal(edgeMetric(edge({ bootstrapVerified: false }), "confidence", 3), null);
  assert.equal(edgeMetric(edge({ bootstrapVerified: undefined }), "confidence", 3), null);
  assert.equal(edgeMetric(edge({ confidence: NaN }), "confidence", 3), null);
  assert.equal(edgeMetric(edge({ confidence: 0 }), "confidence", 3), 0);
  assert.equal(percent(null), "Unavailable");
  assert.equal(percent(0.003), "<1%");
});

test("all metrics use absolute scales that do not depend on other displayed edges", () => {
  const e = edge();
  assert.ok(Math.abs(metricWidth(edgeMetric(e, "evidence", 3)) - 2.4) < 1e-10);
  assert.ok(Math.abs(metricWidth(edgeMetric(e, "confidence", 3)) - 2) < 1e-10);
  assert.equal(edgeMetric(e, "support", 4), 0.5);
  assert.equal(edgeMetric(e, "support", 8), 0.25);
  assert.equal(edgeMetric(e, "support", 0), null);
  assert.equal(metricWidth(0), 0.8);
  assert.equal(metricWidth(1), 2.8);
});

test("relationship labels and direction checks follow resolved direction", () => {
  assert.equal(relationshipLabel(edge({ sign: -1, direction: -1 })), "B ⊣ A");
  assert.equal(hasDirection(edge({ directionConfidence: null })), false);
  assert.equal(hasDirection(edge({ direction: 1, directionConfidence: 0.7 })), true);
});

test("flow, hubs and circle handle cycles and disconnected components", () => {
  const nodes = ["A", "B", "C", "D", "E", "F"].map((id) => node(id));
  const edges = [
    ["A", "B"],
    ["B", "C"],
    ["C", "A"],
    ["D", "E"],
  ].map(([source, target]) => edge({ key: source + target, source, target }));
  for (const layout of [
    buildHierarchicalPositions,
    buildCircularPositions,
    buildConcentricPositions,
  ]) {
    const positions = layout(nodes, edges);
    assert.equal(Object.keys(positions).length, nodes.length);
    assert.ok(
      Object.values(positions).every(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
      ),
    );
    assert.deepEqual(
      layout(nodes, edges),
      positions,
      "same topology has deterministic alternative layouts",
    );
  }
});
