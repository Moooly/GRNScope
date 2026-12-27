import type { Core, NodeSingular } from "cytoscape";

export type Rect = { x1: number; x2: number; y1: number; y2: number };
export type LabelCandidate = { id: string; x: number; y: number; radius: number; width: number; height: number; priority: number; degree: number };
export type LabelSide = "center" | "right" | "left" | "bottom" | "top";
type Placement = { rect: Rect; side: LabelSide };
/** Clear space between a circle's rim and a name beside it, in screen px. */
export const LABEL_GAP = 3;
export const labelsOverlap = (a: Rect, b: Rect) => a.x1 < b.x2 + 4 && b.x1 < a.x2 + 4 && a.y1 < b.y2 + 3 && b.y1 < a.y2 + 3;

/** A name that fits inside its circle sits there; any other goes beside the
 * circle, on the side where it covers the fewest links, genes and names. In a
 * crowded network a name with no clear side is dropped rather than printed
 * over another name or gene. With `always`, every name in the budget is shown
 * on its best side (small networks, where each gene must be named). */
export function planLabels(candidates: LabelCandidate[], width: number, height: number, budget: number, reserved: Rect[] = [], always = false, links: Segment[] = []): Map<string, Placement> {
  const placed = new Map<string, Placement>();
  const occupied: Rect[] = [...reserved];
  const grid = new Map<string, LabelCandidate[]>();
  let maxRadius = 0;
  for (const n of candidates) {
    const key = `${Math.floor(n.x/64)},${Math.floor(n.y/64)}`;
    const bucket = grid.get(key) ?? []; bucket.push(n); grid.set(key,bucket);
    maxRadius = Math.max(maxRadius,n.radius+3);
  }
  const touchesNode = (r: Rect, id: string) => {
    for (let x=Math.floor((r.x1-maxRadius)/64);x<=Math.floor((r.x2+maxRadius)/64);x++) {
      for (let y=Math.floor((r.y1-maxRadius)/64);y<=Math.floor((r.y2+maxRadius)/64);y++) {
        for (const n of grid.get(`${x},${y}`) ?? []) {
          if (n.id === id) continue;
          const px=Math.max(r.x1,Math.min(r.x2,n.x)),py=Math.max(r.y1,Math.min(r.y2,n.y));
          if (Math.hypot(px-n.x,py-n.y)<n.radius+3) return true;
        }
      }
    }
    return false;
  };
  const ordered = [...candidates].sort((a, b) => b.priority - a.priority || b.radius - a.radius || b.degree - a.degree || a.id.localeCompare(b.id));
  for (const n of ordered) {
    if (placed.size >= budget) break;
    if (n.x < 0 || n.x > width || n.y < 0 || n.y > height) continue;
    let best: (Placement & { cost: number }) | null = null;
    const spots = n.width <= n.radius * 1.9 ? (["center"] as const) : (["right", "left", "bottom", "top"] as const);
    for (const [order, side] of spots.entries()) {
      const rect = sideRect(n, side);
      // Reject blocked sides before doing circle or line intersection work.
      let overReserved = false, overName = false;
      for (let i = 0; i < occupied.length; i++) {
        if (!labelsOverlap(rect, occupied[i])) continue;
        if (i < reserved.length) overReserved = true;
        else overName = true;
        if (!always || overName) break;
      }
      if (!always && (overReserved || overName)) continue;
      const overGene = touchesNode(rect, n.id);
      if (!always && overGene && n.priority < 5) continue;
      const outside = Math.max(0, -rect.x1) + Math.max(0, rect.x2 - width) + Math.max(0, -rect.y1) + Math.max(0, rect.y2 - height);
      const covered = links.reduce((sum, s) => sum + lengthInside(s, rect.x1, rect.y1, n.width, n.height), 0);
      const cost = (overName ? 1000 : 0) + (overGene ? 400 : 0) + (overReserved ? 300 : 0) + outside * 4 + covered + order * 2;
      if (!best || cost < best.cost) best = { rect, side, cost };
    }
    if (best) {
      occupied.push(best.rect);
      placed.set(n.id, { side: best.side, rect: best.rect });
    }
  }
  return placed;
}

function sideRect(n: LabelCandidate, side: LabelSide): Rect {
  const reach = n.radius + LABEL_GAP;
  const cx = side === "right" ? n.x + reach + n.width / 2 : side === "left" ? n.x - reach - n.width / 2 : n.x;
  const cy = side === "bottom" ? n.y + reach + n.height / 2 : side === "top" ? n.y - reach - n.height / 2 : n.y;
  return { x1: cx - n.width / 2, x2: cx + n.width / 2, y1: cy - n.height / 2, y2: cy + n.height / 2 };
}

export function applyLabelBudget(cy: Core) {
  if (cy.destroyed()) return;
  const zoom = cy.zoom(), nodes = cy.nodes();
  const relative = zoom / (Number(cy.scratch("galaxyFitZoom")) || zoom);
  const pinned = new Set<string>(cy.scratch("publicationPins") ?? []);
  const always = nodes.length <= 60;
  const budget = always ? nodes.length : Math.max(pinned.size, Math.ceil(Math.min(55, Math.sqrt(nodes.length) * 2.2) * Math.max(1, relative)));
  // Canvas text metrics match the renderer's face and weight. The fallback is
  // conservative and also supports headless geometry/export tests.
  let measure = cy.scratch("galaxyLabelMeasure") as CanvasRenderingContext2D | undefined;
  if (!measure && cy.container()) {
    measure = cy.container()!.ownerDocument.createElement("canvas").getContext("2d") ?? undefined;
    cy.scratch("galaxyLabelMeasure", measure);
  }
  const priority = (n: NodeSingular) => pinned.has(n.id()) ? 5 : n.hasClass("traced") || n.selected() ? 4 : n.hasClass("hovered") ? 3 : n.hasClass("traced-neighbour") ? 2 : n.data("layoutAnchor") ? 1 : 0;
  const metrics = (cy.scratch("labelMetrics") ?? new WeakMap()) as WeakMap<NodeSingular, {font: number; text: string; width: number}>;
  cy.scratch("labelMetrics", metrics);
  const candidates = nodes.map(n => {
    const font = Number(n.data("labelSize"))*zoom, text = String(n.data("fullLabel"));
    let metric = metrics.get(n);
    if (!metric || metric.font !== font || metric.text !== text) {
      if (measure) measure.font = `italic 400 ${font}px Arial`;
      metric = { font, text, width: (measure?.measureText(text).width ?? text.length*font*0.62)+2 };
      metrics.set(n, metric);
    }
    return { id: n.id(), ...n.renderedPosition(), radius: n.renderedOuterWidth()/2,
      width: metric.width, height: font*1.2,
      degree: Number(n.data("degree")), priority: priority(n) };
  });
  const bounds = cy.container()?.getBoundingClientRect();
  const reserved = bounds ? Array.from(cy.container()!.parentElement?.querySelectorAll(".galaxy-caption, .galaxy-controls") ?? []).map(element => {
    const rect=element.getBoundingClientRect();
    return { x1: rect.left-bounds.left, x2: rect.right-bounds.left, y1: rect.top-bounds.top, y2: rect.bottom-bounds.top };
  }) : [];
  // Link crossings only matter (and are only affordable) in a readable figure.
  const links: Segment[] = [];
  if (cy.edges().length <= 400) cy.edges().forEach(e => {
    if (e.data("effectHidden")) return;
    const p = e.source().renderedPosition(), q = e.target().renderedPosition();
    links.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y });
  });
  const placements = planLabels(candidates, cy.width(), cy.height(), budget, reserved, always, links);
  cy.batch(() => nodes.forEach(n => {
    const p = placements.get(n.id());
    const side = p?.side ?? "center", gap = LABEL_GAP / zoom;
    const data = {
      label: p ? n.data("fullLabel") : "",
      labelHalign: side === "left" || side === "right" ? side : "center",
      labelValign: side === "top" || side === "bottom" ? side : "center",
      labelOffsetX: side === "right" ? gap : side === "left" ? -gap : 0,
      labelOffsetY: side === "bottom" ? gap : side === "top" ? -gap : 0,
      // A thin white edge keeps a name readable where a link still passes under it.
      labelOutline: side === "center" ? 0 : 2 / zoom,
    };
    const previous = n.data();
    if (previous.label !== data.label || previous.labelHalign !== data.labelHalign ||
        previous.labelValign !== data.labelValign || previous.labelOffsetX !== data.labelOffsetX ||
        previous.labelOffsetY !== data.labelOffsetY || previous.labelOutline !== data.labelOutline) n.data(data);
  }));
}

type Circle = { x: number; y: number; r: number };
/** A link as rendered: midpoint, unit normal, half its drawn width and its two genes. */
export type LinkLabelGeometry = { x: number; y: number; nx: number; ny: number; halfWidth: number; ends: [Circle, Circle] };

/** Top-left corner for a w×h label beside a link: pushed off the midpoint
 * along the link's normal until the box clears the line, on whichever side
 * keeps it inside the canvas and off the two genes. */
export function placeLinkLabel(tip: LinkLabelGeometry, w: number, h: number, bounds: { width: number; height: number }) {
  const margin = 6, gap = 8 + tip.halfWidth;
  const clear = Math.abs(tip.nx) * w / 2 + Math.abs(tip.ny) * h / 2 + gap;
  const overlapCircle = (left: number, top: number, c: Circle) => {
    const dx = Math.max(left - c.x, 0, c.x - (left + w)), dy = Math.max(top - c.y, 0, c.y - (top + h));
    return Math.max(0, c.r + 4 - Math.hypot(dx, dy));
  };
  let best = { left: 0, top: 0, cost: Infinity };
  for (const push of [1, 1.6, 2.4]) {
    for (const side of [1, -1]) {
      const cx = tip.x + side * tip.nx * clear * push, cy = tip.y + side * tip.ny * clear * push;
      const left = cx - w / 2, top = cy - h / 2;
      const outside = Math.max(0, margin - left) + Math.max(0, left + w - bounds.width + margin) + Math.max(0, margin - top) + Math.max(0, top + h - bounds.height + margin);
      const cost = outside * 4 + overlapCircle(left, top, tip.ends[0]) + overlapCircle(left, top, tip.ends[1]) + (push - 1) * 2;
      if (cost < best.cost) best = { left, top, cost };
    }
    if (best.cost < 1) break;
  }
  return {
    left: Math.min(Math.max(best.left, margin), Math.max(margin, bounds.width - w - margin)),
    top: Math.min(Math.max(best.top, margin), Math.max(margin, bounds.height - h - margin)),
  };
}

type Segment = { x1: number; y1: number; x2: number; y2: number };
/** A gene as rendered: centre, radius, its links and its partner genes. */
export type GeneLabelGeometry = { x: number; y: number; r: number; links: Segment[]; genes: Circle[] };

/** Length of a segment inside a box (Liang-Barsky clipping). */
function lengthInside(s: Segment, left: number, top: number, w: number, h: number) {
  // Most segments miss this label. Clip the rest without allocating four
  // coordinate pairs per trial position on every zoom or pan frame.
  const right = left + w, bottom = top + h;
  if ((s.x1 < left && s.x2 < left) || (s.x1 > right && s.x2 > right) ||
      (s.y1 < top && s.y2 < top) || (s.y1 > bottom && s.y2 > bottom)) return 0;
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  let t0 = 0, t1 = 1;
  if (dx !== 0) {
    const a = (left - s.x1) / dx, b = (right - s.x1) / dx;
    t0 = Math.max(t0, Math.min(a,b));
    t1 = Math.min(t1, Math.max(a,b));
  }
  if (dy !== 0) {
    const a = (top - s.y1) / dy, b = (bottom - s.y1) / dy;
    t0 = Math.max(t0, Math.min(a,b));
    t1 = Math.min(t1, Math.max(a,b));
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
}

/** Top-left corner for a w×h label next to a hovered gene: tried above first,
 * then round the gene, on the spot that covers the least of the gene's links
 * and partners and stays inside the canvas. */
export function placeGeneLabel(gene: GeneLabelGeometry, w: number, h: number, bounds: { width: number; height: number }) {
  const margin = 6, gap = 8;
  const angles = [-90, -60, -120, -30, -150, 0, 180, 30, 150, 60, 120, 90];
  let best = { left: 0, top: 0, cost: Infinity };
  angles.forEach((deg, rank) => {
    for (const push of [1, 1.3]) {
      const a = deg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
      const d = (gene.r + gap + Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2) * push;
      const left = gene.x + ux * d - w / 2, top = gene.y + uy * d - h / 2;
      const outside = Math.max(0, margin - left) + Math.max(0, left + w - bounds.width + margin) + Math.max(0, margin - top) + Math.max(0, top + h - bounds.height + margin);
      const covered = gene.links.reduce((sum, s) => sum + lengthInside(s, left - 3, top - 3, w + 6, h + 6), 0);
      const genes = gene.genes.reduce((sum, c) => {
        const dx = Math.max(left - c.x, 0, c.x - (left + w)), dy = Math.max(top - c.y, 0, c.y - (top + h));
        return sum + Math.max(0, c.r + 3 - Math.hypot(dx, dy));
      }, 0);
      const cost = outside * 4 + covered + genes * 2 + rank * 1.5 + (push - 1) * 60;
      if (cost < best.cost) best = { left, top, cost };
    }
  });
  return {
    left: Math.min(Math.max(best.left, margin), Math.max(margin, bounds.width - w - margin)),
    top: Math.min(Math.max(best.top, margin), Math.max(margin, bounds.height - h - margin)),
  };
}
