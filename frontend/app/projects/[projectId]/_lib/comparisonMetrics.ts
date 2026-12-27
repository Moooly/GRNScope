/** Unique edge identities in rank order. Reuse this index for every pair. */
export function indexRanking(keys: string[]) {
  const ranks = new Map<string, number>();
  keys.forEach((key, index) => ranks.set(key, index + 1));
  return ranks;
}

type Ranking = ReadonlyMap<string, number>;

export function compareRankings(a: Ranking, b: Ranking, metric: "jaccard" | "spearman" | "rbo") {
  if (metric === "rbo") return rankBiasedOverlap(a, b);
  if (metric === "spearman") return spearmanSimilarity(a, b);

  let shared = 0;
  for (const key of a.keys()) if (b.has(key)) shared++;
  const union = a.size + b.size - shared;
  return union ? shared / union : 0;
}

// The same geometric weights apply to all pairs. Cache one number per
// depth (at most 1,001 for the comparison controls), never project data.
const persistence = 0.9;
const powers = [1];

function rankBiasedOverlap(a: Ranking, b: Ranking) {
  const depth = Math.max(a.size, b.size);
  if (!depth) return 0;
  for (let k = powers.length; k <= depth; k++) powers.push(persistence ** k);
  // Each shared edge enters the prefix intersection exactly once, when
  // the later of its two ranks is reached. Accumulate instead of rescanning.
  const entries = new Uint32Array(depth + 1);
  for (const [edge, rank] of a) {
    const other = b.get(edge);
    if (other !== undefined) entries[Math.max(rank, other)]++;
  }
  let weighted = 0;
  let overlap = 0;
  for (let k = 1; k <= depth; k++) {
    overlap += entries[k];
    weighted += (1 - persistence) * (overlap / k) * powers[k - 1];
  }
  return weighted + (overlap / depth) * powers[depth];
}

function spearmanSimilarity(a: Ranking, b: Ranking) {
  const union = new Set(a.keys());
  for (const edge of b.keys()) union.add(edge);
  if (union.size < 2) return union.size;
  const missingRank = Math.max(a.size, b.size) + 1;
  const mean = (size: number) =>
    (size * (size + 1) / 2 + (union.size - size) * missingRank) / union.size;
  const meanX = mean(a.size);
  const meanY = mean(b.size);
  let numerator = 0, xx = 0, yy = 0;
  for (const edge of union) {
    const x = (a.get(edge) ?? missingRank) - meanX;
    const y = (b.get(edge) ?? missingRank) - meanY;
    numerator += x * y;
    xx += x ** 2;
    yy += y ** 2;
  }
  const denominator = Math.sqrt(xx * yy);
  return denominator ? numerator / denominator : 0;
}
