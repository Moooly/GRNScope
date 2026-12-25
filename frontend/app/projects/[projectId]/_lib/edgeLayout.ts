export type Point = { x: number; y: number };

/** Places genes in a box: linked genes close, labels apart. Repeatable, because
 * nothing in it is random, so an exported figure matches the screen. */
export function layoutEdges(edges: { source: string; target: string }[], width: number, height: number): Map<string, Point> {
  const genes = [...new Set(edges.flatMap(edge => [edge.source, edge.target]))].sort();
  const at = new Map(genes.map((gene, i) => [gene, i]));
  const links = edges.map(edge => [at.get(edge.source)!, at.get(edge.target)!]);
  // Genes of one component start next to each other, so components do not tangle.
  const parent = genes.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  links.forEach(([a, b]) => { parent[root(a)] = root(b); });
  const size = new Map<number, number>();
  genes.forEach((_, i) => size.set(root(i), (size.get(root(i)) ?? 0) + 1));
  const order = genes.map((_, i) => i).sort((a, b) => size.get(root(b))! - size.get(root(a))! || root(a) - root(b) || a - b);
  const ideal = 0.75 * Math.sqrt((width * height) / Math.max(1, genes.length));
  const points: Point[] = [];
  order.forEach((gene, i) => {
    // A sunflower spiral covers the box evenly, largest component in the middle.
    const angle = i * 2.399963;
    const radius = Math.sqrt((i + 0.5) / genes.length) * 0.45;
    points[gene] = { x: width * (0.5 + radius * Math.cos(angle)), y: height * (0.5 + radius * Math.sin(angle)) };
  });
  const steps = 400;
  for (let step = 0; step < steps; step++) {
    const move = points.map(point => ({ x: (width / 2 - point.x) * 0.12, y: (height / 2 - point.y) * 0.16 }));
    for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
      const dx = points[a].x - points[b].x || 0.01 * (a - b);
      const dy = points[a].y - points[b].y || 0.01;
      const distance = Math.hypot(dx, dy);
      const push = Math.min(ideal, (ideal * ideal) / distance / 3) / distance;
      move[a].x += dx * push; move[a].y += dy * push;
      move[b].x -= dx * push; move[b].y -= dy * push;
    }
    for (const [a, b] of links) {
      const dx = points[a].x - points[b].x;
      const dy = points[a].y - points[b].y;
      const pull = Math.hypot(dx, dy) / ideal / 3;
      move[a].x -= dx * pull; move[a].y -= dy * pull;
      move[b].x += dx * pull; move[b].y += dy * pull;
    }
    const heat = ideal * 0.4 * (1 - step / steps);
    points.forEach((point, i) => {
      const length = Math.hypot(move[i].x, move[i].y) || 1;
      const by = Math.min(length, heat) / length;
      point.x += move[i].x * by;
      point.y += move[i].y * by;
    });
  }
  const fit = (axis: "x" | "y", full: number) => {
    const values = points.map(point => point[axis]);
    const low = Math.min(...values);
    const span = Math.max(...values) - low;
    points.forEach(point => { point[axis] = span < 1 ? full / 2 : ((point[axis] - low) / span) * full; });
  };
  fit("x", width);
  fit("y", height);
  // Move overlapping labels apart, then keep everything inside the box.
  const wide = genes.map(gene => Math.max(26, gene.length * 7.5 + 6));
  const shortest = Math.min(74, ideal * 0.9);
  for (let round = 0; round < 120; round++) {
    let moved = false;
    for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
      const dx = points[b].x - points[a].x;
      const dy = points[b].y - points[a].y;
      const overX = (wide[a] + wide[b]) / 2 - Math.abs(dx);
      const overY = 32 - Math.abs(dy);
      if (overX <= 0 || overY <= 0) continue;
      moved = true;
      if (overY < overX) {
        const by = (overY / 2) * (dy < 0 ? -1 : 1);
        points[a].y -= by; points[b].y += by;
      } else {
        const by = (overX / 2) * (dx < 0 ? -1 : 1);
        points[a].x -= by; points[b].x += by;
      }
    }
    // A short edge would hide under the label of its own gene.
    for (const [a, b] of links) {
      const dx = points[b].x - points[a].x || 0.01;
      const dy = points[b].y - points[a].y;
      const length = Math.hypot(dx, dy);
      if (length >= shortest) continue;
      moved = true;
      const by = (shortest - length) / 2 / length;
      points[a].x -= dx * by; points[a].y -= dy * by;
      points[b].x += dx * by; points[b].y += dy * by;
    }
    points.forEach(point => {
      point.x = Math.min(width, Math.max(0, point.x));
      point.y = Math.min(height, Math.max(0, point.y));
    });
    if (!moved) break;
  }
  return new Map(genes.map((gene, i) => [gene, points[i]]));
}
