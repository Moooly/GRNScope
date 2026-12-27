import type { Core } from "cytoscape";
import { FIG_CATEGORICAL } from "../figureTheme";

/** Coloured areas behind the genes of each community. The genes keep their own
 * colours, so an area adds the grouping without hiding who is a TF. */
type Point = { x: number; y: number };
export type Disc = Point & { id: string; r: number };
export type CommunityArea = { group: number; members: Disc[]; path: string; closed: boolean; label: Point };

/** Space between a gene and the rim of its area, in model units. */
export const COMMUNITY_PAD = 24;

export const communityColor = (group: number) => FIG_CATEGORICAL[(group - 1) % FIG_CATEGORICAL.length];
/** Solid rather than see-through, so files and overlaps look the same everywhere. */
export function communityTint(group: number, strength = 0.13) {
  const hex = communityColor(group);
  return `#${[1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * strength).toString(16).padStart(2, "0")).join("")}`;
}

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return sorted.length < 3 ? sorted : [...half(sorted), ...half(sorted.reverse())];
}

/** Whether a gene lies inside a convex outline or within `gap` of it. */
function touches(outline: Point[], disc: Disc, gap: number) {
  let inside = true;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy || 1;
    if (dx * (disc.y - a.y) - dy * (disc.x - a.x) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((disc.x - a.x) * dx + (disc.y - a.y) * dy) / length));
    if (Math.hypot(disc.x - a.x - t * dx, disc.y - a.y - t * dy) < gap + disc.r) return true;
  }
  return inside;
}

/** One smooth outline per community. If that would take in a gene of another
 * community, the area follows the community's own edges instead. */
export function communityAreas(discs: Disc[], links: [string, string][], groups: ReadonlyMap<string, number>): CommunityArea[] {
  const byGroup = new Map<number, Disc[]>();
  for (const disc of discs) {
    const group = groups.get(disc.id);
    if (group === undefined) continue;
    const members = byGroup.get(group);
    if (members) members.push(disc);
    else byGroup.set(group, [disc]);
  }
  const at = new Map(discs.map(d => [d.id, d]));
  return [...byGroup].sort(([a], [b]) => a - b).map(([group, members]) => {
    const top = members.reduce((best, d) => d.y - d.r < best.y - best.r ? d : best);
    const area = { group, members, label: { x: top.x, y: top.y - top.r } };
    const outline = hull(members.flatMap(d => Array.from({ length: 40 }, (_, i) => ({ x: d.x + d.r * Math.cos(i * Math.PI / 20), y: d.y + d.r * Math.sin(i * Math.PI / 20) }))));
    const clean = !discs.some(d => groups.has(d.id) && groups.get(d.id) !== group && touches(outline, d, COMMUNITY_PAD));
    const path = clean
      ? `M${outline.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join("L")}Z`
      : links.filter(([a, b]) => groups.get(a) === group && groups.get(b) === group && at.has(a) && at.has(b))
        .map(([a, b]) => `M${at.get(a)!.x.toFixed(2)} ${at.get(a)!.y.toFixed(2)}L${at.get(b)!.x.toFixed(2)} ${at.get(b)!.y.toFixed(2)}`).join("");
    return { ...area, path, closed: clean };
  });
}

/** The areas of the network on screen or in a figure. */
export function graphCommunities(cy: Core, groups: ReadonlyMap<string, number>) {
  const discs = cy.nodes().map(n => ({ id: n.id(), ...n.position(), r: Number(n.data("diameter")) / 2 || 12 }));
  const links: [string, string][] = [];
  cy.edges().forEach(e => { if (!e.data("effectHidden")) links.push([e.source().id(), e.target().id()]); });
  return communityAreas(discs, links, groups);
}

/** SVG markup of the areas; the caller sets the model → page transform. */
export const communityMarkup = (areas: CommunityArea[]) => areas.map(({ group, members, path, closed }) => {
  const tint = communityTint(group), width = 2 * COMMUNITY_PAD;
  const genes = closed ? "" : members.map(d => `<circle cx="${d.x.toFixed(2)}" cy="${d.y.toFixed(2)}" r="${(d.r + COMMUNITY_PAD).toFixed(2)}" fill="${tint}"/>`).join("");
  return `<g data-community="${group}"><path d="${path}" fill="${closed ? tint : "none"}" stroke="${tint}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>${genes}</g>`;
}).join("");
