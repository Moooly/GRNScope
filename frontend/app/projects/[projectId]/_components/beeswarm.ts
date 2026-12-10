/**
 * Beeswarm layout (as in ggbeeswarm): points stay on the centre line and only
 * step sideways, alternating right and left, when they would overlap a point
 * already placed. Deterministic, so points never move between renders.
 */
export function beeswarmOffsets(ys: number[], radius: number, maxOffset: number) {
  const gap = radius * 2 + 0.4;
  const order = ys.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  // Values arrive in ascending y order. Only the last point in each
  // candidate column can be the nearest collision in that column.
  const placed = new Map<number, number>();
  const offsets = new Array<number>(ys.length).fill(0);
  order.forEach(({ value, index }) => {
    const free = (x: number) => {
      for (const [px, py] of placed) {
        if ((px - x) ** 2 + (py - value) ** 2 < gap * gap) return false;
      }
      return true;
    };
    let chosen = 0;
    for (let step = 0; step * gap <= maxOffset; step += 1) {
      const candidates = step === 0 ? [0] : [step * gap, -step * gap];
      const hit = candidates.find(free);
      if (hit !== undefined) {
        chosen = hit;
        break;
      }
      chosen = step % 2 ? step * gap : -step * gap;
    }
    chosen = Math.max(-maxOffset, Math.min(maxOffset, chosen));
    placed.set(chosen, value);
    offsets[index] = chosen;
  });
  return offsets;
}
