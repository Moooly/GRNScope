/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const ts = require('typescript');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act } = React;
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
global.window = dom.window;
global.document = dom.window.document;
global.requestAnimationFrame = callback => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.ResizeObserver = class { observe() {} disconnect() {} };
global.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = require('react-dom/client');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } }).outputText, filename);
require.extensions['.tsx'] = require.extensions['.ts'];
const ProjectOutputExports = require('../app/projects/[projectId]/_components/ProjectOutputExports.tsx').default;
const edge = (id, source, target) => ({ key: id+source+target, source, target, score: 0.9, confidence: 0.8, count: 1, rank: 1, perAlgorithmScores: { [id]: 0.9 }, supportingAlgorithms: [id], direction: 1, directionConfidence: 1, directionCoverage: 1, sign: 1, signConfidence: 1, signCoverage: 1, bootstrapVerified: true });

test('exports unvisited comparison and network tables without triggering browser downloads; unavailable figures stay excluded', async () => {
  const holder = document.createElement('div'); document.body.append(holder);
  const root = createRoot(holder);
  const rows = { A: [edge('A','SOX9','FGF9')], B: [edge('B','SOX9','FGF9')] };
  let outputs = [], anchors = 0;
  const originalClick = dom.window.HTMLAnchorElement.prototype.click;
  dom.window.HTMLAnchorElement.prototype.click = () => { anchors++; };
  const onChange = next => { outputs = next; };
  try {
    await act(async () => {
      root.render(React.createElement(ProjectOutputExports, { insights: { algorithmEdgeRows: rows, algorithmMetaMap: new Map([['A',{ directed:true }],['B',{ directed:true }]]), algorithmResults: {}, activeAlgorithmIds:['A','B'], selectedResultScopeId:'global', tasks:[], visualizationContext: null, isContextLoading:false }, networkEdges: rows.A, onChange, onReady() {} }));
    });
    const tables = outputs.filter(output => output.group === 'tables');
    assert.ok(tables.some(output => output.label.includes('method-agreement')));
    assert.ok(tables.some(output => output.label.includes('key regulators')));
    assert.ok(tables.some(output => output.label.includes('Distribution table')));
    assert.ok(!outputs.some(output => output.group === 'figures' && output.label.includes('repeat-run')));
    for (const output of tables) {
      const files = await output.build('svg', new AbortController().signal);
      assert.equal(files.length, 1, output.label);
      assert.match(files[0].filename, /^analysis_outputs\/tables\//);
      assert.ok((await files[0].blob.text()).length > 0);
    }
    assert.equal(anchors, 0, 'collecting a ZIP never clicks separate download links');
    assert.ok(outputs.filter(output => output.group === 'figures').every(output => output.formats.includes('svg') && output.formats.includes('png')));
  } finally {
    await act(async () => root.unmount()); holder.remove();
    dom.window.HTMLAnchorElement.prototype.click = originalClick;
  }
});

test('exports the group comparison when the project has one', async () => {
  const holder = document.createElement('div'); document.body.append(holder);
  const root = createRoot(holder);
  let outputs = [];
  const targets = ['T1','T2','T3','T4','T5'].map(gene => ({ gene, effect: 'up', groups: 'b', difference: 1 }));
  const groupReport = {
    comparison: { group_a: 'healthy', group_b: 'disease', group_column: 'g', donor_column: 'd', cell_type: null, status: 'prepared', cells_a: 90, cells_b: 90,
      design: { kind: 'paired', testable: true, donors_a: ['1','2','3'], donors_b: ['1','2','3'] }, edges: { cells_per_group: 90, gene_count: 40, genes_left_out: [], available: true } },
    methods: ['A'], completed_methods: ['A'], sat_out: [], tf_list_used: true,
    regulators: { tested: true, too_few_targets: 0, minimum_effect: 0.2, minimum_targets: 5, rows: [{ regulator: 'SOX9', difference: 1, expression_difference: 0.6, donors_a: [0,0,0], donors_b: [1,1,1], targets, p_value: 0.001, q_value: 0.001, low: 0.5, high: 1.5, changed: true }] },
    edges: { methods: ['A'], strong_rank: 5, weak_rank: 20, noise: null, similarity: null, shared: { regulator: [2], all: [2] }, changed: [{ source: 'SOX9', target: 'T1', directed: true, regulator: true, side: 'b', methods: ['A'], ranks: { A: [null, 1] }, correlation: [0.02, 0.4] }] },
    genes: { tested: true, rows: [{ gene: 'T1', regulator: false, mean_a: 1, mean_b: 2, difference: 1, donors_a: [1,1,1], donors_b: [2,2,2], p_value: 0.001, q_value: 0.001, changed: true }] },
  };
  try {
    await act(async () => {
      root.render(React.createElement(ProjectOutputExports, { insights: { algorithmEdgeRows: {}, algorithmMetaMap: new Map([['A',{ name:'Method A' }]]), algorithmResults: {}, activeAlgorithmIds:[], selectedResultScopeId:'global', tasks:[], visualizationContext: null, isContextLoading:false }, networkEdges: [], groupReport, onChange: next => { outputs = next; }, onReady() {} }));
    });
    assert.ok(outputs.some(output => output.group === 'figures' && /regulators that change/i.test(output.label)));
    const figures = outputs.filter(output => output.group === 'figures');
    assert.equal(figures.length, 4);
    for (const figure of figures) assert.deepEqual([...figure.formats].sort(), ['png', 'svg'], figure.label);
    const edges = outputs.find(output => output.group === 'tables' && /edges that change/i.test(output.label));
    const [file] = await edges.build('svg', new AbortController().signal);
    assert.equal(file.filename, 'analysis_outputs/tables/differential/differential-edges.csv');
    assert.match(await file.blob.text(), /"SOX9","T1","yes","disease","1","Method A","0.02","0.4",">20","1"/);
    assert.ok(outputs.some(output => output.group === 'tables' && /genes that change/i.test(output.label)));
  } finally {
    await act(async () => root.unmount()); holder.remove();
  }
});

test('empty network filters exclude the missing chart from ZIP exports', async () => {
  const root = createRoot(document.createElement('div'));
  let outputs = [];
  try {
    await act(async () => {
      root.render(React.createElement(ProjectOutputExports, {
        insights: {
          algorithmEdgeRows: { A: [] }, algorithmMetaMap: new Map(), algorithmResults: {},
          activeAlgorithmIds: ['A'], selectedResultScopeId: 'global', tasks: [],
          visualizationContext: null, isContextLoading: false,
        },
        networkEdges: [], onChange: next => { outputs = next; }, onReady() {},
      }));
    });
    assert.ok(!outputs.some(output => /evidence and confidence/i.test(output.label)));
  } finally { await act(async () => root.unmount()); }
});
