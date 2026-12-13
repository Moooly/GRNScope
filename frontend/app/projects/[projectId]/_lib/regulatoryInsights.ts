import { buildBeelineRanking } from "./benchmark";
import type { AggregatedEdge, AlgorithmResultEdge } from "./types";
import { hasDirection } from "../_components/networkVisualEncoding";

export type Rankings = { id: string; edges: AlgorithmResultEdge[] }[];
export function robustness(input: Rankings) {
  const genes = new Set<string>();
  for (const { edges } of input)
    for (const e of edges) {
      genes.add(e.source);
      genes.add(e.target);
    }
  const possible = genes.size * (genes.size - 1);
  // Sparse rank sums. Every missing pair gets the midpoint of the method's
  // remaining ranks. Subtract that constant instead of allocating G² slots.
  type Pair = { source: string; target: string; sum: number; offset: Map<number, number> };
  const pairs = new Map<string, Pair>();
  const methods: string[] = [];
  for (const { id, edges } of input) {
    const list = buildBeelineRanking({ algorithmId: id, edges, candidateGenes: genes }).filter(
      (e) => e.score > 0,
    );
    if (!list.length) continue;
    const index = methods.push(id) - 1,
      tail = (list.length + 1 + possible) / 2;
    list.forEach(({ source, target }, i) => {
      const key = JSON.stringify([source, target]);
      const pair = pairs.get(key) ?? { source, target, sum: 0, offset: new Map<number, number>() };
      const delta = i + 1 - tail;
      pair.sum += delta;
      pair.offset.set(index, delta);
      pairs.set(key, pair);
    });
  }
  const sorted = [...pairs.values()].sort(
    (a, b) => a.sum - b.sum || a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
  );
  const baseline = sorted.slice(0, 200);
  const ranks = methods.map((_, i) => {
    const delta = (e: Pair) => e.sum - (e.offset.get(i) ?? 0);
    const lookup = new Map(baseline.map((e) => [e, 0]));
    // Sort a shallow copy. The stable secondary key must be gene order, not baseline order.
    sorted
      .filter((e) => e.offset.size > 1 || !e.offset.has(i))
      .sort(
        (a, b) => delta(a) - delta(b) || a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
      )
      .forEach((e, j) => {
        if (lookup.has(e)) lookup.set(e, j + 1);
      });
    return lookup;
  });
  return {
    methods,
    total: sorted.length,
    rows: baseline.map((e, i) => ({
      source: e.source,
      target: e.target,
      rank: i + 1,
      ranks: ranks.map((r) => r.get(e) || null),
    })),
  };
}

export function retention(rows: ReturnType<typeof robustness>["rows"], cutoff: number) {
  const top = rows.slice(0, cutoff);
  const kept = top.map((e) => e.ranks.map((r) => r !== null && r <= cutoff));
  return {
    stable: kept.filter((row) => row.every(Boolean)).length,
    lost: (top[0]?.ranks ?? []).map((_, i) => kept.filter((row) => !row[i]).length),
  };
}

export function orient(edges: AggregatedEdge[]) {
  return edges.map((e) =>
    e.direction === -1 && hasDirection(e)
      ? { ...e, source: e.target, target: e.source, direction: 1 as const }
      : e,
  );
}

export function commonRegulators(edges: AggregatedEdge[], targets: string[]) {
  const genes = new Set(targets);
  const groups = new Map<string, Map<string, AggregatedEdge>>();
  for (const edge of edges) {
    if (!hasDirection(edge) || !genes.has(edge.target) || edge.source === edge.target) continue;
    const hits = groups.get(edge.source) ?? new Map<string, AggregatedEdge>();
    if (!hits.has(edge.target) || hits.get(edge.target)!.score < edge.score) hits.set(edge.target, edge);
    groups.set(edge.source, hits);
  }
  return [...groups]
    .map(([gene, hits]) => ({
      gene,
      hits,
      mean: [...hits.values()].reduce((s, e) => s + e.score, 0) / hits.size,
    }))
    .sort((a, b) => b.hits.size - a.hits.size || b.mean - a.mean || a.gene.localeCompare(b.gene));
}

export function shortestPath(edges: AggregatedEdge[], start: string, end: string) {
  const next = new Map<string, AggregatedEdge[]>();
  for (const e of edges)
    if (hasDirection(e)) {
      if (!next.has(e.source)) next.set(e.source, []);
      next.get(e.source)!.push(e);
    }
  const queue = [start],
    seen = new Set(queue),
    parent = new Map<string, AggregatedEdge>();
  for (let i = 0; i < queue.length && !seen.has(end); i++) {
    for (const e of next.get(queue[i]) ?? [])
      if (!seen.has(e.target)) {
        parent.set(e.target, e);
        seen.add(e.target);
        queue.push(e.target);
      }
  }
  const path: AggregatedEdge[] = [];
  for (let node = end; parent.has(node); ) {
    const e = parent.get(node)!;
    path.push(e);
    node = e.source;
  }
  return path.reverse();
}

export type Link = { source: string; target: string; directed: boolean };
// Deterministic local modularity maximization on the simple undirected projection.
function communities(adj: Set<number>[]) {
  const labels = adj.map((_, i) => i),
    vol = adj.map((row) => row.size),
    m = vol.reduce((a, b) => a + b, 0);
  for (let pass = 0; pass < 40; pass++) {
    let changed = false;
    adj.forEach((neighbors, i) => {
      const counts = new Map<number, number>();
      neighbors.forEach((j) => counts.set(labels[j], (counts.get(labels[j]) ?? 0) + 1));
      const previous = labels[i];
      vol[previous] -= neighbors.size;
      const gain = (label: number) => (counts.get(label) ?? 0) * m - vol[label] * neighbors.size;
      let best = previous;
      for (const label of counts.keys()) if (gain(label) > gain(best)) best = label;
      vol[best] += neighbors.size;
      labels[i] = best;
      if (best !== previous) changed = true;
    });
    if (!changed) break;
  }
  const sizes = new Map<number, number>();
  labels.forEach((i) => sizes.set(i, (sizes.get(i) ?? 0) + 1));
  const sorted = [...sizes.keys()].sort((a, b) => sizes.get(b)! - sizes.get(a)! || a - b);
  const byId = new Map(sorted.map((id, i) => [id, i + 1]));
  return labels.map((id) => byId.get(id)!);
}

// Brandes' unweighted shortest-path dependency accumulation.
function bridges(adj: Set<number>[]) {
  const n = adj.length,
    total = new Float64Array(n),
    samples = Math.min(n, 256);
  const sources = adj.map((_, i) => i);
  let seed = 42;
  for (let i = n - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [sources[i], sources[j]] = [sources[j], sources[i]];
  }
  for (const source of sources.slice(0, samples)) {
    const dist = new Int32Array(n).fill(-1),
      paths = new Float64Array(n),
      dep = new Float64Array(n);
    const queue = [source];
    dist[source] = 0;
    paths[source] = 1;
    for (let k = 0; k < queue.length; k++) {
      const v = queue[k];
      for (const w of adj[v]) {
        if (dist[w] === -1) {
          dist[w] = dist[v] + 1;
          queue.push(w);
        }
        if (dist[w] === dist[v] + 1) paths[w] += paths[v];
      }
    }
    for (let k = queue.length - 1; k > 0; k--) {
      const w = queue[k];
      total[w] += dep[w];
      for (const v of adj[w]) if (dist[v] + 1 === dist[w]) dep[v] += (paths[v] / paths[w]) * (1 + dep[w]);
    }
  }
  return total.map((value) => (n > 2 ? (value * n) / samples / ((n - 1) * (n - 2)) : 0));
}

export function architecture(edges: Link[]) {
  const genes = [...new Set(edges.flatMap((e) => [e.source, e.target]))].sort();
  const index = new Map(genes.map((g, i) => [g, i]));
  const n = genes.length,
    sets = () => genes.map(() => new Set<number>());
  const adj = sets(),
    out = sets(),
    incoming = sets(),
    walk = sets();
  for (const e of edges) {
    const a = index.get(e.source)!,
      b = index.get(e.target)!;
    if (a === b) continue;
    adj[a].add(b);
    adj[b].add(a);
    walk[a].add(b);
    if (e.directed) {
      out[a].add(b);
      incoming[b].add(a);
    } else walk[b].add(a);
  }
  let pr = genes.map(() => 1 / n);
  for (let k = 0; k < 100; k++) {
    const dangling = pr.reduce((s, p, i) => s + (walk[i].size ? 0 : p), 0);
    const next = genes.map(() => (0.15 + 0.85 * dangling) / n);
    walk.forEach((row, i) => row.forEach((j) => (next[j] += (0.85 * pr[i]) / row.size)));
    const error = next.reduce((s, p, i) => s + Math.abs(p - pr[i]), 0);
    pr = next;
    if (error < 1e-10) break;
  }
  const group = communities(adj),
    centrality = bridges(adj);
  const motifs = { feedback: 0, feedforward: 0, mutual: 0 };
  const participation = new Uint32Array(n);
  out.forEach((row, i) =>
    row.forEach((j) => {
      if (j > i && out[j].has(i)) {
        motifs.mutual++;
        participation[i]++;
        participation[j]++;
      }
      for (const k of out[j]) {
        if (k === i) continue;
        if (row.has(k)) {
          motifs.feedforward++;
          participation[i]++;
          participation[j]++;
          participation[k]++;
        }
        if (i < j && i < k && out[k].has(i)) {
          motifs.feedback++;
          participation[i]++;
          participation[j]++;
          participation[k]++;
        }
      }
    }),
  );
  const nodes = genes.map((gene, i) => ({
    gene,
    group: group[i],
    degree: adj[i].size,
    incoming: incoming[i].size,
    outgoing: out[i].size,
    pageRank: pr[i],
    between: centrality[i],
    motifs: participation[i],
  }));
  return {
    nodes,
    motifs,
    groups: new Set(group).size,
    density: n < 2 ? 0 : nodes.reduce((s, v) => s + v.degree, 0) / (n * (n - 1)),
  };
}
