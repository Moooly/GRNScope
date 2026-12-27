/** Linear sample quantiles at fractional positions (n − 1)p. */
export function quartiles(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  function at(p: number) {
    const position = (sorted.length - 1) * p;
    const left = sorted[Math.floor(position)];
    return left + (sorted[Math.ceil(position)] - left) * (position % 1);
  }
  return { q1: at(0.25), median: at(0.5), q3: at(0.75) };
}

/** Use the same units per pixel on both axes so vector angles match the embedding. */
export function fieldProjection(groups: { x: number; y: number }[][], width: number, height: number, padding: number) {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (const group of groups) {
    for (const { x, y } of group) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
  }
  const cx = left === Infinity ? 0 : (left + right) / 2;
  const cy = bottom === Infinity ? 0 : (bottom + top) / 2;
  const scale = Math.min(
    (width - 2 * padding) / Math.max(1e-9, right - left),
    (height - 2 * padding) / Math.max(1e-9, top - bottom),
  );
  return {
    mapX: (x: number) => width / 2 + (x - cx) * scale,
    mapY: (y: number) => height / 2 - (y - cy) * scale,
  };
}
