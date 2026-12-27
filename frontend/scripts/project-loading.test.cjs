/* eslint-disable @typescript-eslint/no-require-imports -- Compile TypeScript for the Node regression harness. */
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
const { createRoot } = require('react-dom/client');
function create(element) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  root.render(element);
  return {
    container,
    update: (next) => root.render(next),
    unmount: () => { root.unmount(); container.remove(); },
  };
}
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
}).outputText, filename);
require.extensions['.tsx'] = require.extensions['.ts'];
require.extensions['.css'] = () => {};
const useProjectDetailData = require('../app/projects/[projectId]/_hooks/useProjectDetailData.ts').default;
const { loadCompletedAlgorithmResults } = require('../app/projects/[projectId]/_lib/loadResults.ts');
const { startPolling } = require('../app/_lib/polling.ts');
const { getClientId } = require('../app/_lib/clientIdentity.ts');
const { clearCachedResults, setCachedResults, getCachedResults } = require('../app/projects/[projectId]/_lib/resultsCache.ts');
const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
global.IS_REACT_ACT_ENVIRONMENT = true;

test('completed networks load once and unchanged results are reused until a rerun', async (t) => {
  let revision = 1, edgeFetches = 0;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.endsWith('/results')) return json({ job_id: 'same-job', results: [{ algorithm_id: 'A', status: 'Completed', completed_at_timestamp: revision }] });
    edgeFetches++;
    return json({ result: { algorithm_id: 'A', top_edges: [revision, 2, 3] } });
  });
  const full = await loadCompletedAlgorithmResults('cache-test');
  assert.deepEqual(full.A.top_edges, [1, 2, 3]);
  assert.equal(edgeFetches, 1);
  assert.equal(await loadCompletedAlgorithmResults('cache-test', full), full);
  assert.equal(edgeFetches, 1);
  revision = 2;
  const rerun = await loadCompletedAlgorithmResults('cache-test', full);
  assert.deepEqual(rerun.A.top_edges, [2, 2, 3]);
  assert.equal(edgeFetches, 2);
});

test('polling waits for a slow request and aborts cleanly on navigation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = deferred();
  let count = 0, signal;
  const stop = startPolling(async (s) => { count++; signal = s; await pending.promise; }, 5000, true);
  t.mock.timers.tick(20000);
  assert.equal(count, 1);
  pending.resolve();
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(4999);
  assert.equal(count, 1);
  t.mock.timers.tick(1);
  assert.equal(count, 2);
  stop();
  assert.equal(signal.aborted, true);
  t.mock.timers.tick(20000);
  assert.equal(count, 2);
});

test('the last completed task finishes loading and unchanged polls preserve graph inputs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pendingEdge = deferred();
  let completed = false, edgeSignal, state, root;
  const calls = [];
  const manifest = { project_id: 'finish-test', project_name: 'Test' };
  t.mock.method(global, 'fetch', async (url, init) => {
    calls.push(url);
    if (url.endsWith('/status')) return json({ detail_revision: 'v1', latest_job: {
      job_id: 'job', tasks: [{ algorithm_id: 'A', status: completed ? 'Completed' : 'Running' }],
    } });
    if (url.endsWith('/algorithms')) return json([]);
    if (url.endsWith('/metadata')) return json({ metadata: { gene_count: 2 } });
    if (url.endsWith('/results')) return json({ job_id: 'job', results: completed ? [{ algorithm_id: 'A', status: 'Completed' }] : [] });
    if (url.includes('/results/A')) { edgeSignal = init.signal; return pendingEdge.promise; }
    return json({ detail_revision: 'v1', project: manifest, latest_job: { job_id: 'job', tasks: [{ algorithm_id: 'A', status: completed ? 'Completed' : 'Running' }] } });
  });
  function Harness() { state = useProjectDetailData({ projectId: 'finish-test', isDemoRoute: false }); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  const originalProject = state.project, originalMetadata = state.metadata;
  calls.length = 0;
  await act(async () => { t.mock.timers.tick(5000); });
  assert.deepEqual(calls.map(url => url.split('/').pop()), ['status']);
  assert.equal(state.project, originalProject);
  assert.equal(state.metadata, originalMetadata);
  completed = true;
  await act(async () => { t.mock.timers.tick(5000); });
  assert.equal(state.latestJob.tasks[0].status, 'Completed');
  assert.equal(edgeSignal.aborted, false, 'job completion must not abort its final edge request');
  await act(async () => { pendingEdge.resolve(json({ result: { algorithm_id: 'A', top_edges: [{ source: 'X', target: 'Y' }] } })); });
  assert.equal(state.algorithmResults.A.top_edges.length, 1);
  assert.equal(state.isLoadingCompletedResults, false);
  await act(async () => root.unmount());
  clearCachedResults('finish-test');
});

test('navigating while metadata and edges load cannot publish the previous project', async (t) => {
  const oldMetadata = deferred(), oldEdges = deferred();
  let state, root, oldSignal;
  t.mock.method(global, 'fetch', async (url, init) => {
    if (url.endsWith('/algorithms')) return json([]);
    const old = url.includes('/old/');
    if (url.endsWith('/metadata')) return old ? oldMetadata.promise : json({ metadata: { gene_count: 9 } });
    if (url.endsWith('/results')) return json({ results: [{ algorithm_id: 'A', status: 'Completed' }] });
    if (url.includes('/results/A')) {
      if (old) { oldSignal = init.signal; return oldEdges.promise; }
      return json({ result: { algorithm_id: 'A', top_edges: ['new'] } });
    }
    return json({ project: { project_id: url.endsWith('/old') ? 'old' : 'new' }, latest_job: null });
  });
  function Harness({ id }) { state = useProjectDetailData({ projectId: id, isDemoRoute: false }); return null; }
  await act(async () => { root = create(React.createElement(Harness, { id: 'old' })); });
  await act(async () => root.update(React.createElement(Harness, { id: 'new' })));
  assert.equal(oldSignal.aborted, true);
  await act(async () => {
    oldMetadata.resolve(json({ metadata: { gene_count: 1 } }));
    oldEdges.resolve(json({ result: { algorithm_id: 'A', top_edges: ['old'] } }));
  });
  assert.equal(state.project.project_id, 'new');
  assert.equal(state.metadata.gene_count, 9);
  assert.deepEqual(state.algorithmResults.A.top_edges, ['new']);
  await act(async () => root.unmount());
  clearCachedResults('new');
});

test('the full-result cache evicts older projects and superseded jobs', () => {
  const result = {};
  for (let i = 0; i < 4; i++) setCachedResults(`bounded-${i}`, 'job', result);
  assert.equal(getCachedResults('bounded-0', 'job'), undefined);
  assert.equal(getCachedResults('bounded-1', 'job'), result);
  setCachedResults('bounded-1', 'rerun', result);
  assert.equal(getCachedResults('bounded-1', 'job'), undefined);
  assert.equal(getCachedResults('bounded-1', 'rerun'), result);
  for (let i = 0; i < 4; i++) clearCachedResults(`bounded-${i}`);
});

test('a malformed browser cookie recovers instead of breaking every API request', (t) => {
  const previous = global.document;
  global.document = { cookie: 'grnscope_client_id=%invalid' };
  t.after(() => { if (previous === undefined) delete global.document; else global.document = previous; });
  assert.match(getClientId(), /^[A-Za-z0-9_-]{16,128}$/);
});

test('a transient failure on first load retries the complete saved result', async (t) => {
  let state, root;
  let attempts = 0;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.endsWith('/algorithms')) return json([]);
    if (url.endsWith('/metadata')) return json({ metadata: {} });
    if (url.endsWith('/results')) return json({ results: [{ algorithm_id: 'A', status: 'Completed' }] });
    if (url.endsWith('/results/A') && ++attempts === 1) return new Response('', { status: 503 });
    if (url.endsWith('/results/A')) return json({ result: { algorithm_id: 'A', top_edges: ['recovered'] } });
    return json({ project: { project_id: 'preview-retry' }, latest_job: null });
  });
  function Harness() { state = useProjectDetailData({ projectId: 'preview-retry', isDemoRoute: false }); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  assert.equal(attempts, 2);
  assert.deepEqual(state.algorithmResults.A.top_edges, ['recovered']);
  assert.equal(state.completedResultsError, '');
  assert.equal(state.isLoadingCompletedResults, false);
  await act(async () => root.unmount());
  clearCachedResults('preview-retry');
});

test('an explicit refresh supersedes an old in-flight result without stale replacement', async (t) => {
  const oldEdges = deferred();
  let refreshed = false, oldSignal, state, root;
  t.mock.method(global, 'fetch', async (url, init) => {
    if (url.endsWith('/algorithms')) return json([]);
    if (url.endsWith('/metadata')) return json({ metadata: {} });
    if (url.endsWith('/results')) return json({ results: [{ algorithm_id: 'A', status: 'Completed', completed_at_timestamp: refreshed ? 2 : 1 }] });
    if (url.includes('/results/A')) {
      if (!refreshed) { oldSignal = init.signal; return oldEdges.promise; }
      return json({ result: { algorithm_id: 'A', top_edges: ['fresh'] } });
    }
    return json({ project: { project_id: 'refresh-test' }, latest_job: null });
  });
  function Harness() { state = useProjectDetailData({ projectId: 'refresh-test', isDemoRoute: false }); return null; }
  await act(async () => { root = create(React.createElement(Harness)); });
  refreshed = true;
  await act(async () => state.refreshProjectData());
  assert.equal(oldSignal.aborted, true);
  await act(async () => oldEdges.resolve(json({ result: { algorithm_id: 'A', top_edges: ['stale'] } })));
  assert.deepEqual(state.algorithmResults.A.top_edges, ['fresh']);
  assert.equal(state.isLoadingProject, false);
  assert.equal(state.isLoadingCompletedResults, false);
  await act(async () => root.unmount());
  clearCachedResults('refresh-test');
});


test('cached results are reannotated when the project species changes within the same job', async (t) => {
  let species = 'human', requests = 0;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.endsWith('/results')) return json({ job_id: 'same-job', results: [{ algorithm_id: 'A', status: 'Completed' }] });
    requests++;
    return json({ result: { algorithm_id: 'A', top_edges: [], genome_reference: { species } } });
  });
  const human = await loadCompletedAlgorithmResults('species-cache', {}, { coordinateSpecies: 'human' });
  species = 'mouse';
  const mouse = await loadCompletedAlgorithmResults('species-cache', human, { coordinateSpecies: 'mouse' });
  assert.equal(mouse.A.genome_reference.species, 'mouse');
  assert.equal(requests, 2);
  assert.equal(await loadCompletedAlgorithmResults('species-cache', mouse, { coordinateSpecies: 'mouse' }), mouse);
  assert.equal(requests, 2);
});

test('new project identities are session-only and existing browser identities retain their expiry', () => {
  const name = 'grnscope_client_id';
  const cookie = () => dom.cookieJar.getCookiesSync('http://localhost').find(item => item.key === name);
  const original = cookie();
  try {
    document.cookie = name + '=; Path=/; Max-Age=0';
    const fresh = getClientId();
    assert.equal(cookie().isPersistent(), false);
    assert.equal(getClientId(), fresh);
    const existing = 'already_saved_client_id';
    document.cookie = name + '=' + existing + '; Path=/; Max-Age=3600';
    assert.equal(getClientId(), existing);
    assert.equal(cookie().maxAge, 3600);
  } finally {
    document.cookie = name + '=; Path=/; Max-Age=0';
    if (original) dom.cookieJar.setCookieSync(original, 'http://localhost');
  }
});

test('AnnData layers select the detected scale and preserve an explicit override on submission', async (t) => {
  let props, root;
  const mockModule = (path, exports) => {
    const id = require.resolve(path);
    const previous = require.cache[id];
    require.cache[id] = { id, loaded: true, exports };
    t.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id]; });
  };
  mockModule('../app/projects/_components/CreateProjectModal.tsx', (value) => { props = value; return null; });
  mockModule('../app/projects/_lib/inspectExpressionFile.ts', {});
  const Flow = require('../app/projects/_components/CreateProjectFlow.tsx').default;
  const submissions = [];
  const matrix = (key, scale) => ({ key, label: key, gene_count: 5, cell_count: 10, gene_names: ['X'],
    detection: { detected_state: scale, confidence: 'high', reasons: ['Test fixture'] } });
  t.mock.method(global, 'fetch', async (url, init) => {
    if (url.endsWith('/algorithms')) return json([{ id: 'PEARSON', name: 'Pearson', docker_image: 'test:1', active: true, recommended: true }]);
    if (url.endsWith('/inspect-expression')) return json({ ok: true, selected_matrix: 'X', matrices: [matrix('X','log_normalized'),matrix('raw','raw')] });
    if (url.endsWith('/infer-species')) return json({inference:{species:'human'}});
    if (url.endsWith('/create-pending')) {
      submissions.push([init.body.get('matrix_state'), init.body.get('matrix_state_source'), init.body.get('expression_matrix_layer')]);
      return json({ ok: false, errors: ['Stop after inspecting the submitted configuration.'] });
    }
    throw new Error('Unexpected request ' + url);
  });
  const initialValues = { projectName: 'scale test', selectedIds: ['PEARSON'] };
  await act(async () => { root = create(React.createElement(Flow, {open:true, initialValues, onClose() {}})); });
  try {
    await act(async () => { props.setExpressionFile(new File(['fixture'], 'test.h5ad')); });
    assert.equal(props.matrixState, 'log_normalized');
    await act(async () => props.onExpressionMatrixLayerChange('raw'));
    assert.equal(props.matrixState, 'raw');
    await act(async () => { await props.onStartAnalysis(); });
    await act(async () => props.setMatrixState('normalized'));
    await act(async () => { await props.onStartAnalysis(); });
    assert.deepEqual(submissions, [['raw','automatic','raw'], ['normalized','user_override','raw']]);
  } finally { await act(async () => root.unmount()); }
});

test('opening a completed 13-method demo fetches one index and one batched response', async (t) => {
  clearCachedResults('demo');
  const ids = Array.from({length:13}, (_,i) => 'method' + i);
  const reads = [];
  t.mock.method(global,'fetch',async url => {
    if (url.endsWith('/algorithms')) return json([]);
    if (url.endsWith('/metadata')) return json({metadata:{}});
    if (url.endsWith('/results')) {
      reads.push(url);
      return json({ job_id:'demo', results: ids.map(algorithm_id => ({algorithm_id,status:'Completed'})) });
    }
    if (url.includes('/results/batch')) {
      reads.push(url);
      const batch = Object.fromEntries(ids.map(algorithm_id => [
        algorithm_id,
        { algorithm_id, top_edges: [], genome_reference: { species: 'human' } },
      ]));
      return json({ ok: true, results: batch });
    }
    if (url.includes('/results/')) {
      reads.push(url);
      return json({result:{algorithm_id:url.split('/').pop(),top_edges:[],genome_reference:{species:'human'}}});
    }
    return json({project:{project_id:'demo'},latest_job:{job_id:'demo',tasks:[]}});
  });
  let root, state;
  function Demo() { state = useProjectDetailData({projectId:'demo',isDemoRoute:true}); return null; }
  await act(async () => { root = create(React.createElement(Demo)); });
  try {
    assert.deepEqual(Object.keys(state.algorithmResults), ids);
    assert.equal(reads.length, 2);
    assert.equal(new Set(reads).size, 2);
  } finally { await act(async () => root.unmount()); clearCachedResults('demo'); }
});

test('idle context loading yields to an explicit request and revisiting a gene selection reuses it', async t => {
  const { useVisualizationContext } = require('../app/projects/[projectId]/_hooks/useVisualizationContext.ts');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const project = { project_id: 'views' }, metadata = {};
  let calls = 0, state, root, address;
  t.mock.method(global, 'fetch', async url => { address = String(url); return json({ revision: ++calls }); });
  function Harness({ genes, group = null }) {
    state = useVisualizationContext('views', group, project, metadata, genes, true);
    return null;
  }
  await act(async () => { root = create(React.createElement(Harness, { genes: [] })); });
  assert.equal(calls, 0);
  await act(async () => state.request());
  assert.equal(state.context.revision, 1);
  await act(async () => root.update(React.createElement(Harness, { genes: ['B'] })));
  assert.equal(state.context.revision, 2);
  await act(async () => root.update(React.createElement(Harness, { genes: [] })));
  await act(async () => t.mock.timers.tick(3000));
  assert.equal(state.context.revision, 1);
  assert.equal(calls, 2);
  // Each dataset of a two-dataset project has a context of its own.
  await act(async () => root.update(React.createElement(Harness, { genes: ['B'], group: 'b' })));
  assert.equal(state.context.revision, 3);
  assert.match(address, /\?group=b&genes=B$/);
  await act(async () => root.unmount());
});

test('a network table windows 18351 edges and exports every sorted match', async t => {
  const Table = require('../app/projects/[projectId]/_components/network/TablePanel.tsx').default;
  const noop = () => {};
  const edges = Array.from({ length: 18351 }, (_, i) => ({
    key: String(i), source: 'Hub', target: 'G' + i, sign: 1, direction: 1,
    score: i / 18351, count: 1, confidence: 1, supportingAlgorithms: ['A'],
  }));
  let root, csvBlob;
  t.mock.method(URL, 'createObjectURL', blob => { csvBlob = blob; return 'blob:test'; });
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', noop);
  await act(async () => { root = create(React.createElement(Table, {
    edges, nodes: [], methodCount: 1, selectedGene: null, selectedEdgeKey: null,
    onSelectGene: noop, onSelectEdge: noop, onHoverEdge: noop, onHide: noop, overviewContent: 'Overview',
  })); });
  const container = root.container;
  await act(async () => container.querySelectorAll('[role=tab]')[1].click());
  const visible = () => [...container.querySelectorAll('[data-key]')];
  assert.ok(visible().length <= 33);
  assert.equal(visible()[0].dataset.key, '18350');
  const body = container.querySelector('.tp-body');
  await act(async () => { body.scrollTop = edges.length * 36; body.dispatchEvent(new window.Event('scroll')); });
  assert.equal(visible().at(-1).dataset.key, '0');
  await act(async () => container.querySelector('.tp-foot button').click());
  const lines = (await csvBlob.text()).split('\n');
  assert.equal(lines.length, edges.length + 1);
  assert.match(lines[1], /^Hub,G18350,/);
  assert.match(lines.at(-1), /^Hub,G0,/);
  const search = container.querySelector('input[type=search]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'G18350');
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  assert.equal(visible().length, 1);
  await act(async () => root.unmount());
});

test('threshold drafts commit once after typing, on Enter or blur, and step buttons apply immediately', async t => {
  const Controls = require('../app/projects/[projectId]/_components/ResultsControlsSection.tsx').default;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const updates = [];
  function Harness() {
    const [value, setValue] = React.useState(0.5);
    return React.createElement(Controls, {
      completedAlgorithmIds: ['A'], selectedAlgorithmIds: ['A'],
      onChangeSelectedAlgorithmIds() {}, evidenceThreshold: value,
      onChangeEvidenceThreshold(next) { updates.push(next); setValue(next); },
      confidenceThreshold: 0, consensusThreshold: 1, isConsensusView: false,
    });
  }
  let root;
  await act(async () => { root = create(React.createElement(Harness)); });
  await act(async () => root.container.querySelector('button[aria-expanded]').click());
  const input = root.container.querySelector('input[aria-label="Evidence"]');
  const type = text => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await type('8');
  await type('85');
  await act(async () => t.mock.timers.tick(349));
  assert.deepEqual(updates, []);
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(updates, [0.85]);
  await type('90');
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await type('20');
  await act(async () => input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })));
  await act(async () => root.container.querySelector('button[aria-label="Increase Evidence"]').click());
  await act(async () => t.mock.timers.tick(500));
  assert.deepEqual(updates, [0.85, 0.9, 0.2, 0.25]);
  await act(async () => root.unmount());
});

test('chart marks grow once in view and stay static for exports and reduced motion', async () => {
  const { FigureSvg } = require('../app/projects/[projectId]/_components/FigureReveal.tsx');
  const preference = new window.EventTarget();
  const frames = [];
  let notify, view, cancelled = false;
  const ref = React.createRef();
  const render = (key, className) => React.createElement('div', { className },
    React.createElement(FigureSvg, { ref, key }, React.createElement('rect', {
      'data-plot-enter': 'up', height: 80,
    })));
  global.IntersectionObserver = class {
    constructor(callback) { notify = height => callback([{
      isIntersecting: height > 0, intersectionRect: { height }, boundingClientRect: { height: 100 },
    }]); }
    observe() {}
    disconnect() {}
  };
  window.matchMedia = () => preference;
  window.SVGElement.prototype.animate = keyframes => {
    frames.push(keyframes);
    return { finished: Promise.resolve(), cancel() { cancelled = true; } };
  };
  try {
    await act(() => { view = create(render(1, 'grn-results')); });
    notify(5);
    assert.equal(frames.length, 0);
    assert.ok(ref.current.hasAttribute('data-awaiting-view'));
    notify(60);
    notify(0);
    notify(100);
    assert.deepEqual(frames, [[{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }]]);
    assert.equal(ref.current.cloneNode(true).firstChild.getAttribute('height'), '80');
    preference.matches = true;
    preference.dispatchEvent(new window.Event('change'));
    assert.ok(cancelled);
    await act(() => view.update(render(2, 'grn-results')));
    assert.ok(!ref.current.hasAttribute('data-awaiting-view'));
    preference.matches = false;
    await act(() => view.update(render(3, '')));
    assert.ok(!ref.current.hasAttribute('data-awaiting-view'));
  } finally {
    if (view) await act(() => view.unmount());
    delete window.SVGElement.prototype.animate;
    delete window.matchMedia;
    delete global.IntersectionObserver;
  }
});

test('only the active trajectory stroke is revealed from start to end', () => {
  const { playTrajectory } = require('../app/projects/[projectId]/_components/trajectoryMotion.ts');
  const plot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  assert.deepEqual(playTrajectory(plot), []);
  plot.innerHTML = '<mask id="m" data-ui=""><path /></mask><g data-plot-enter="trace"><path /></g><circle /><text />';
  const calls = [];
  for (const element of plot.querySelectorAll('*')) {
    element.animate = (frames, options) => calls.push({ element, frames, options });
  }
  playTrajectory(plot);
  assert.deepEqual(calls.map(call => call.element), [plot.querySelector('g'), plot.querySelector('mask path')]);
  assert.deepEqual(calls[1].frames.map(frame => frame.strokeDashoffset), ['1', '0']);
  assert.equal(calls[1].options.duration, 550);
});

test('a slow history refresh cannot restore a deleted project', async t => {
  const { loadProjectHistory, writeCachedProjectHistory, readCachedProjectHistory } =
    require('../app/projects/_lib/projectHistoryCache.ts');
  const pending = deferred();
  let calls = 0;
  t.mock.method(global, 'fetch', () => ++calls === 1 ? pending.promise : Promise.resolve(json({ ok: true, projects: [] })));
  const loading = loadProjectHistory();
  writeCachedProjectHistory([]);
  pending.resolve(json({ ok: true, projects: [{ id: 'deleted' }] }));
  assert.deepEqual(await loading, []);
  assert.deepEqual(readCachedProjectHistory(), []);
});

test('hidden tabs pause polling and refresh once when visible', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let count = 0;
  const visibility = value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new window.Event('visibilitychange'));
  };
  visibility('hidden');
  const stop = startPolling(async () => { count++; }, 5000, true);
  try {
    t.mock.timers.tick(30000);
    assert.equal(count, 0);
    visibility('visible');
    visibility('hidden');
    visibility('visible');
    assert.equal(count, 1);
    await Promise.resolve();
    visibility('hidden');
    t.mock.timers.tick(30000);
    assert.equal(count, 1);
    visibility('visible');
    assert.equal(count, 2);
  } finally {
    stop();
    delete document.visibilityState;
  }
});

test('stability points preserve tie order and reuse free columns', () => {
  const { beeswarmOffsets } = require('../app/projects/[projectId]/_components/beeswarm.ts');
  assert.deepEqual(beeswarmOffsets([12, 0, 0, 0, 12], 2.3, 10), [0, 0, 5, -5, 5]);
  assert.deepEqual(beeswarmOffsets([], 2.3, 10), []);
});

test('blocked cookies keep a consistent temporary project ID within the page', () => {
  const original = getClientId();
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set() {} });
  try {
    const temporary = getClientId();
    assert.notEqual(temporary, original);
    assert.equal(getClientId(), temporary);
  } finally {
    delete document.cookie;
  }
  assert.equal(getClientId(), original);
});

test('comparison metrics preserve overlap at each depth, including unequal and missing ranks', () => {
  const { compareRankings, indexRanking } = require('../app/projects/[projectId]/_lib/comparisonMetrics.ts');
  const score = (a, b, metric) => compareRankings(indexRanking(a), indexRanking(b), metric);
  for (const a of [[], ['a'], ['a', 'b', 'c'], ['c', 'b', 'a', 'd']]) {
    for (const b of [[], ['a'], ['d', 'e'], ['c', 'b', 'a'], ['a', 'b', 'c']]) {
      const depth = Math.max(a.length, b.length);
      let expected = 0;
      for (let k = 1; k <= depth; k++) {
        const common = a.slice(0, k).filter(edge => b.slice(0, k).includes(edge)).length;
        expected += (common / k) * 0.9 ** (k - 1) * (k === depth ? 1 : 0.1);
      }
      assert.ok(Math.abs(score(a, b, 'rbo') - expected) < 1e-12);
      const union = new Set([...a, ...b]);
      assert.equal(score(a, b, 'jaccard'), union.size ? a.filter(edge => b.includes(edge)).length / union.size : 0);
    }
  }
  assert.equal(score([], [], 'spearman'), 0);
  assert.equal(score(['a'], ['a'], 'spearman'), 1);
  assert.equal(score(['a', 'b'], ['b', 'a'], 'spearman'), -1);
  assert.equal(score(['a', 'b'], ['b', 'c'], 'spearman'), -0.5);
});

test('comparison grids center the same columns and tied regulators share competition ranks', () => {
  const { agreementHeatmapLayout, rankRegulators } = require('../app/projects/[projectId]/_components/AgreementFigures.tsx');
  const methods = Array.from({ length: 12 }, (_, i) => 'Method' + i);
  for (const width of [658, 755, 1026, 1300]) {
    const layout = agreementHeatmapLayout(methods, 90, width);
    assert.ok(layout.width <= width);
    assert.equal(layout.left + layout.plotSize / 2, layout.width / 2);
  }
  assert.ok(agreementHeatmapLayout(methods, 90, 320).cell >= 34);
  const edges = ['AX', 'AX', 'AA', 'BY', 'CZ', 'BX', 'AY', 'CX'].map(([source, target]) => ({ source, target }));
  const rows = rankRegulators(['M'], () => edges, () => true, 5);
  assert.deepEqual(rows.map(row => [row.gene, row.ranks[0]]), [['A', 1], ['B', 1], ['C', 3]]);
});

test('matrix keyboard navigation skips the diagonal and has one entry point', async () => {
  const { AgreementHeatmap, agreementHeatmapLayout } = require('../app/projects/[projectId]/_components/AgreementFigures.tsx');
  const methods = ['A', 'B', 'C'];
  let root, selected;
  await act(async () => {
    root = create(React.createElement(AgreementHeatmap, {
      methods, layout: agreementHeatmapLayout(methods, 80, 680),
      similarity: () => 0.5, sizeOf: () => 100, topK: 100, metricLabel: 'Jaccard',
      showValues: true, selectedPair: ['A', 'B'], onSelectPair: pair => { selected = pair; },
    }));
  });
  const entries = root.container.querySelectorAll('g[tabindex="0"]');
  assert.equal(entries.length, 1);
  await act(async () => entries[0].dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' })));
  assert.deepEqual(selected, ['C', 'B']);
  assert.match(document.activeElement.getAttribute('aria-label'), /C and B/);
  await act(async () => root.unmount());
});

test('direct upload accepts one matrix or one per group and recovers from invalid drops', async () => {
  const ExpressionUpload = require('../app/projects/_components/ExpressionUpload.tsx').default;
  let root;
  const selected = [];
  await act(async () => {
    root = create(React.createElement(ExpressionUpload, { onFile: (...files) => selected.push(files.filter(Boolean).map(file => file.name).join('+')) }));
  });
  const csv = new window.File(['sample'], 'matrix.CSV');
  const h5ad = new window.File(['sample'], 'matrix.h5ad');
  async function drop(...files) {
    const event = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files } });
    await act(async () => root.container.querySelector('label').dispatchEvent(event));
    assert.equal(event.defaultPrevented, true);
  }
  await drop(csv, h5ad);
  assert.match(root.container.textContent, /same file type/);
  await drop(csv, csv, csv);
  assert.match(root.container.textContent, /or two files/);
  await drop(new window.File([], 'matrix.txt'));
  await drop({ name: 'large.csv', size: 500 * 1024 * 1024 + 1 });
  assert.match(root.container.textContent, /500 MB or less/);
  assert.deepEqual(selected, []);
  await drop(csv);
  assert.equal(root.container.querySelector('[role=alert]'), null);
  await drop(h5ad);
  await drop(csv, new window.File(['sample'], 'other.csv'));
  assert.deepEqual(selected, ['matrix.CSV', 'matrix.h5ad', 'matrix.CSV+other.csv']);
  await act(async () => root.unmount());
});

test('homepage network uses the signed demo links and a single keyboard entry point', async () => {
  const Preview = require('../app/_components/DemoNetworkPreview.tsx').default;
  const reference = new Set(fs.readFileSync('public/samples/sample_ground_truth_network.csv', 'utf8').trim().split(/\r?\n/).slice(1));
  let root;
  await act(async () => { root = create(React.createElement(Preview)); });
  try {
    const toggle = root.container.querySelector('button[aria-expanded]');
    function checkView(expanded) {
      assert.equal(toggle.getAttribute('aria-expanded'), String(expanded));
      const edges = root.container.querySelectorAll('path[marker-end]');
      assert.equal(edges.length, expanded ? 33 : 21);
      const genes = new Set([...root.container.querySelectorAll('g[tabindex] text')].map(label => label.textContent));
      assert.equal(genes.size, expanded ? 15 : 10);
      assert.equal(root.container.querySelectorAll('g[tabindex="0"]').length, 1);
      for (const edge of edges) {
        const [source, action, target] = edge.querySelector('title').textContent.split(' ');
        const positive = action === 'activates';
        assert.ok(genes.has(source) && genes.has(target));
        assert.ok(reference.has([source, target, positive ? '+' : '-'].join(',')), edge.textContent);
        assert.equal(edge.getAttribute('marker-end'), positive ? 'url(#preview-arrow)' : 'url(#preview-bar)');
      }
    }
    checkView(false);
    await act(async () => toggle.click());
    checkView(true);
    const start = root.container.querySelector('g[tabindex="0"]');
    await act(async () => start.focus());
    await act(async () => start.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })));
    assert.notEqual(document.activeElement, start);
    assert.equal(root.container.querySelectorAll('g[tabindex="0"]').length, 1);
    assert.equal(root.container.querySelector('g[tabindex="0"]'), document.activeElement);
    await act(async () => toggle.click());
    checkView(false);
  } finally {
    await act(async () => root.unmount());
  }
});

test('distribution quartiles interpolate without changing the original observations', () => {
  const { quartiles } = require('../app/projects/[projectId]/_lib/figureStatistics.ts');
  const values = [4, 1, NaN, 2, 3];
  assert.deepEqual(quartiles(values), { q1: 1.75, median: 2.5, q3: 3.25 });
  assert.deepEqual(values, [4, 1, NaN, 2, 3]);
  assert.deepEqual(quartiles([4]), { q1: 4, median: 4, q3: 4 });
  assert.equal(quartiles([Infinity]), null);
});

test('paired field projections preserve angles and share bounds even for asymmetric data', () => {
  const { fieldProjection } = require('../app/projects/[projectId]/_lib/figureStatistics.ts');
  const groups = [[{x: 0, y: 0}], [{x: 14, y: 1}], [{x: -6, y: -2}]];
  const left = fieldProjection(groups, 520, 304, 24);
  const right = fieldProjection(groups.reverse(), 520, 304, 24);
  assert.ok(Math.abs(left.mapX(1) - left.mapX(0) - (left.mapY(0) - left.mapY(1))) < 1e-9);
  assert.equal(left.mapX(14), right.mapX(14));
  assert.equal(left.mapY(1), right.mapY(1));
  assert.equal(left.mapX(-6), 24);
  assert.equal(right.mapX(14), 496);
  assert.equal(fieldProjection([], 520, 304, 24).mapY(0), 152);
});

test('standalone SVG captions survive XML round trips without selection or hover artifacts', async () => {
  const { downloadSvg } = require('../app/projects/[projectId]/_lib/downloads.ts');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 400 100');
  svg.setAttribute('data-figure-caption', 'A & B · agreement < 1');
  svg.innerHTML = '<g data-ui=""><text>Hover</text></g><text tabindex="0" fill="blue" data-export-fill="black">Score</text>';
  const old = global.XMLSerializer;
  global.XMLSerializer = window.XMLSerializer;
  try {
    let file;
    downloadSvg(svg, 'fig.svg', blob => { file = blob; });
    const parsed = new window.DOMParser().parseFromString(await file.text(), 'image/svg+xml');
    assert.equal(parsed.querySelector('parsererror'), null);
    assert.equal(parsed.querySelector('title').textContent, svg.dataset.figureCaption);
    assert.equal(parsed.querySelector('svg svg text').getAttribute('fill'), 'black');
    assert.equal(parsed.querySelector('[data-ui], [tabindex]'), null);
    assert.ok(Number(parsed.documentElement.getAttribute('height')) > 100);
    assert.ok(svg.querySelector('[data-ui]'));
  } finally {
    if (old === undefined) delete global.XMLSerializer;
    else global.XMLSerializer = old;
  }
});

test('benchmark plots include saved bootstrap observations and omit the track when absent', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const { SummaryHeatmap } = require('../app/projects/[projectId]/_components/BenchmarkFigures.tsx');
  const chart = bootstrap => {
    const parent = document.createElement('div');
    const rows = [{ id: 'Test', auprcRatio: 1, eprRatio: 1, auroc: 0.5, runtime: null, bootstrap }];
    parent.innerHTML = renderToStaticMarkup(React.createElement(SummaryHeatmap, { rows, showSigned: false, showStability: false }));
    return parent;
  };
  const runs = [1.1, 1.25, 1.6].map((auprc_ratio, i) => ({ run_id: 'run-' + i, auprc_ratio }));
  const plot = chart({ runs, run_count: runs.length, minimum: 1.1, median: 1.25, maximum: 1.6 });
  const marks = plot.querySelectorAll('circle title');
  assert.deepEqual([...marks].map(mark => mark.textContent), runs.map(run => run.run_id + ' · ' + run.auprc_ratio.toFixed(3) + '×'));
  assert.match(plot.textContent, /1\.25 \[1\.10–1\.60\]/);
  assert.doesNotMatch(chart(null).textContent, /bootstrap range/i);
});

test('submission exposes the private bookmark, preserves view on dismiss and never recreates a revoked token', async (t) => {
  const Share = require('../app/projects/[projectId]/_components/ProjectShareLink.tsx').default;
  const methods = [];
  const original = window.location.href;
  window.history.replaceState(null, '', '/projects/receipt?submitted=1&view=comparison');
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/receipt/share-link'));
    methods.push(options.method || 'GET');
    return json({ token: options.method === 'DELETE' ? null : 'bookmark' });
  });
  let root;
  await act(async () => { root = create(React.createElement(Share, {projectId:'receipt', submitted:true, status:'Queued', expiresAt: 1800000000})); });
  try {
    assert.equal(root.container.querySelector('input').value, 'http://localhost/projects/receipt#share=bookmark');
    assert.match(root.container.textContent, /Scheduled deletion/);
    assert.match(root.container.textContent, /Queued/);
    assert.equal(root.container.querySelector('form'), null);
    await act(async () => [...root.container.querySelectorAll('button')].find(b => b.textContent === 'Revoke link').click());
    assert.equal(root.container.querySelector('input'), null);
    assert.deepEqual(methods, ['GET','DELETE']);
    await act(async () => root.container.querySelector('[aria-label="Dismiss private link"]').click());
    assert.equal(window.location.search, '?view=comparison');
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, '', original);
  }
});

test('private bookmark authorizes the matching project only', async (t) => {
  const { apiFetch } = require('../app/_lib/clientIdentity.ts');
  const original = window.location.href;
  window.history.replaceState(null, '', '/projects/example?view=benchmark#share=bookmark');
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.ok(!url.includes('bookmark'));
    return options.headers.get('X-GRNScope-Share-Token');
  });
  try {
    assert.equal(await apiFetch('/api/projects/example/status'), 'bookmark');
    assert.equal(await apiFetch('/api/projects/other/status'), null);
    assert.equal(await apiFetch('/api/projects'), null);
  } finally { window.history.replaceState(null, '', original); }
});

test('a running project shows its bookmark without opting into optional email', async (t) => {
  const Share = require('../app/projects/[projectId]/_components/ProjectShareLink.tsx').default;
  const methods = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    methods.push(options.method || 'GET');
    return json({token: 'test-token', notifications: true, notification_state: 'off'});
  });
  let root;
  await act(async () => {
    root = create(React.createElement(Share, {projectId: 'notify', submitted: true, status: 'Running'}));
  });
  try {
    const panel = root.container.querySelector('details');
    assert.equal(panel.open, false);
    assert.match(panel.querySelector('summary').textContent, /optional/i);
    assert.match(panel.querySelector('input[type=email]').getAttribute('aria-label'), /optional/i);
    assert.ok(root.container.querySelector('input[readonly]').value.endsWith('#share=test-token'));
    assert.deepEqual(methods, ['GET']);
  } finally { await act(async () => root.unmount()); }
});

test('compact batches restore shared and grouped rows, nulls and ties without extra requests', async t => {
  const fields = ['source', 'target', 'rank', 'score', 'confidence'];
  const rows = [['A','B',1.5,0.8,null], ['C','B',1.5,0.8,0]];
  const expected = rows.map(row => Object.fromEntries(fields.map((key,i) => [key,row[i]])));
  const reads = [];
  t.mock.method(global, 'fetch', async url => {
    reads.push(url);
    if (url.endsWith('/results')) return json({results:['A','B'].map(algorithm_id => ({algorithm_id, status:'Completed'}))});
    return json({results:{
      A: {edge_fields:fields, top_edges:rows, scopes:{global:{status:'Completed'}}},
      B: {top_edges:[], scopes:{group_a:{edge_fields:fields,top_edges:rows}, group_b:{top_edges:expected}}},
    }});
  });
  const result = await loadCompletedAlgorithmResults('compact');
  assert.equal(reads.length, 2);
  assert.match(reads[1], /compact=true/);
  assert.deepEqual(result.A.top_edges, expected);
  assert.equal(result.A.scopes.global.top_edges, result.A.top_edges);
  assert.deepEqual(result.B.scopes.group_a.top_edges, expected);
  assert.deepEqual(result.B.scopes.group_b.top_edges, expected);
  assert.ok(!('edge_fields' in result.B.scopes.group_a));
});

test('changed result revision invalidates a completed method even with identical job timestamps', async t => {
  let revision = 'r1';
  t.mock.method(global, 'fetch', async url => {
    if (url.endsWith('/results')) return json({job_id:'j',results:[{algorithm_id:'A',status:'Completed',result_revision:revision}]});
    return json({result:{algorithm_id:'A',top_edges:[revision]}});
  });
  const original = await loadCompletedAlgorithmResults('rewrite');
  revision = 'r2';
  const updated = await loadCompletedAlgorithmResults('rewrite',original);
  assert.deepEqual(updated.A.top_edges,['r2']);
  assert.deepEqual(original.A.top_edges,['r1']);
});

test('differential reports load on demand, survive tab changes and never cross revisions', async t => {
  const {useGroupComparison} = require('../app/projects/[projectId]/_hooks/useGroupComparison.ts');
  let state, root, calls = 0;
  t.mock.method(global, 'fetch', async () => ++calls === 2 ? new Response('', {status:503}) : json({calls}));
  function Harness({enabled, version}) { state=useGroupComparison('group-demo', enabled, version); return null; }
  const render = (enabled,version='v1') => React.createElement(Harness,{enabled,version});
  await act(async () => { root=create(render(false)); });
  try {
    assert.equal(calls,0);
    await act(async () => root.update(render(true)));
    assert.equal(state.report.calls,1);
    await act(async () => root.update(render(false)));
    await act(async () => root.update(render(true)));
    assert.equal(calls,1);
    await act(async () => root.update(render(true,'v2')));
    assert.equal(state.report,null);
    assert.equal(state.failed,true);
    await act(async () => state.retry());
    assert.equal(state.report.calls,3);
  } finally { await act(async () => root.unmount()); }
});

test('the algorithm catalog shares requests, isolates cancellations and recovers from failures', async t => {
  const file = require.resolve('../app/algorithms/_lib/catalog.ts');
  const previous = require.cache[file];
  delete require.cache[file];
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
  const {fetchActiveAlgorithms,fetchAlgorithmById} = require(file);
  let calls=0;
  t.mock.method(global,'fetch',async () => ++calls === 1 ? new Response('',{status:503}) :
    json([{id:'GENIE3',name:'GENIE3',active:true,docker_image:'test:1'}]));
  await assert.rejects(fetchActiveAlgorithms(), /temporarily unavailable/);
  const controller = new AbortController();
  const cancelled = fetchActiveAlgorithms(controller.signal);
  const other = fetchActiveAlgorithms();
  controller.abort();
  await assert.rejects(cancelled, { name:'AbortError' });
  const [algorithm] = await other;
  assert.equal(algorithm.id,'GENIE3');
  assert.equal(await fetchAlgorithmById('GENIE3'),algorithm);
  assert.equal(calls,2);
});

test('a browser that throws on cookie access can still open projects', () => {
  const original = getClientId();
  const deny = () => { throw new DOMException('Blocked', 'SecurityError'); };
  Object.defineProperty(document, 'cookie', { configurable: true, get: deny, set: deny });
  try {
    const temporary = getClientId();
    assert.notEqual(temporary, original);
    assert.equal(getClientId(), temporary);
  } finally { delete document.cookie; }
  assert.equal(getClientId(), original);
});

test('virtualized rows use phone heights and follow the viewport when it changes', async t => {
  const Table = require('../app/projects/[projectId]/_components/network/TablePanel.tsx').default;
  const original = window.matchMedia;
  const viewport = new window.EventTarget();
  viewport.matches = true;
  window.matchMedia = () => viewport;
  t.after(() => { window.matchMedia = original; });
  const noop = () => {};
  const edges = Array.from({ length: 1000 }, (_, i) => ({
    key: String(i), source: 'H', target: 'G' + i, direction: 1, sign: 1,
    score: 1 - i / 1000, count: 1, confidence: 1, supportingAlgorithms: ['A'],
  }));
  let root;
  await act(async () => { root = create(React.createElement(Table, {
    edges, nodes: [], methodCount: 1, selectedGene: null, selectedEdgeKey: null,
    onSelectGene: noop, onSelectEdge: noop, onHoverEdge: noop, onHide: noop, overviewContent: 'Overview',
  })); });
  try {
    await act(async () => root.container.querySelectorAll('[role=tab]')[1].click());
    const body = root.container.querySelector('.tp-body');
    await act(async () => { body.scrollTop = 4400; body.dispatchEvent(new window.Event('scroll')); });
    const offset = () => parseInt(body.querySelector('[aria-hidden=true] td').style.height);
    assert.equal(offset(), (100 - 8) * 44);
    assert.ok(body.querySelector('[data-key="100"]'));
    await act(async () => { viewport.matches = false; viewport.dispatchEvent(new window.Event('change')); });
    assert.equal(offset(), (Math.floor(4400 / 36) - 8) * 36);
    assert.ok(body.querySelector('[data-key="122"]'));
  } finally { await act(async () => root.unmount()); }
});
