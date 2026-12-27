"use client";

import { useId, useState } from "react";

// Coordinates are in the same viewBox in both views. The outside labels
// sit on two baselines so the three central genes can be read left to right.
type Position = [x: number, y: number, radius: number, labelY: number, labelX?: number];
const overview = {
  CBX2:   [54, 64, 13, -34],
  SRY:    [118, 166, 34, 0],
  NR5A1:  [54, 268, 13, 34],
  DKK1:   [202, 64, 13, -34],
  SOX9:   [284, 166, 42, 0],
  DMRT1:  [202, 268, 15, 34],
  FGF9:   [368, 64, 13, -34],
  WNT4:   [524, 64, 16, -34],
  CTNNB1: [454, 166, 43, 0],
  FOXL2:  [382, 268, 16, 34],
} satisfies Record<string, Position>;

const network = {
  UGR:    [40, 166, 10, 38],
  CBX2:   [91, 64, 12, -34],
  NR5A1:  [108, 268, 12, 34],
  GATA4:  [104, 166, 12, -33],
  SRY:    [177, 166, 30, 0],
  DKK1:   [222, 64, 11, -34],
  DMRT1:  [203, 268, 13, 34],
  SOX9:   [302, 166, 36, 0],
  PGD2:   [303, 64, 11, -34],
  DHH:    [307, 239, 11, 0, -41],
  FGF9:   [397, 64, 12, -34],
  WNT4:   [505, 64, 14, -34],
  CTNNB1: [451, 166, 38, 0],
  FOXL2:  [418, 268, 15, 34],
  RSPO1:  [530, 166, 10, 37, -14],
} satisfies Record<string, Position>;

type Gene = keyof typeof network;
type Layout = Partial<Record<Gene, Position>>;
type Link = [Gene, Gene, "+" | "-", number?];
// Each signed link occurs in public/samples/sample_ground_truth_network.csv.
const links: Link[] = [
  ["UGR", "CBX2", "+", 8], ["UGR", "GATA4", "+"], ["UGR", "NR5A1", "+"],
  ["CBX2", "NR5A1", "+", 68], ["CBX2", "SRY", "+"], ["CBX2", "SOX9", "+", -18],
  ["NR5A1", "GATA4", "+"], ["GATA4", "SRY", "+"], ["NR5A1", "SRY", "+"],
  ["NR5A1", "SOX9", "+", -2], ["SRY", "DKK1", "+"], ["SRY", "DMRT1", "+"],
  ["SRY", "SOX9", "+", -24], ["SOX9", "SRY", "+", -24],
  ["SOX9", "DMRT1", "+"], ["SOX9", "DKK1", "+"], ["SOX9", "DHH", "+"],
  ["SOX9", "PGD2", "+", -14], ["PGD2", "SOX9", "+", -14],
  ["FGF9", "SOX9", "+", -13], ["SOX9", "FGF9", "+", -13],
  ["WNT4", "RSPO1", "+"], ["WNT4", "CTNNB1", "+"], ["RSPO1", "CTNNB1", "+"],
  ["CTNNB1", "FOXL2", "+"], ["WNT4", "FOXL2", "+"],
  ["WNT4", "FGF9", "-"], ["SOX9", "CTNNB1", "-", -22], ["CTNNB1", "SOX9", "-", -22],
  ["SOX9", "FOXL2", "-", -12], ["FOXL2", "SOX9", "-", -12],
  ["FOXL2", "DMRT1", "-", -23], ["DMRT1", "FOXL2", "-", -23],
];

const ink = { "+": "#3d789c", "-": "#b75a42" };
const teal = new Set<Gene>(["WNT4", "RSPO1", "CTNNB1", "FOXL2"]);

function edgePath([source, target, , bend = 0]: Link, layout: Layout) {
  const start = layout[source], end = layout[target];
  if (!start || !end) return null;
  const [x, y, r] = start, [u, v, s] = end;
  // The outside arcs skirt the side labels. The bottom pair passes below DHH.
  if (source === "WNT4" && target === "FOXL2") {
    return layout === overview ? "M532 81 C570 174 521 259 405 268" : "M521 69 C599 93 582 265 440 268";
  }
  if (layout === network) {
    if (source === "CBX2" && target === "NR5A1") return "M77 71 C-19 120 -10 234 90 264";
    if (source === "UGR" && target === "NR5A1") bend = -13;
    if (source === "DMRT1" && target === "FOXL2") bend = 7;
    if (source === "FOXL2" && target === "DMRT1") bend = -43;
  }
  const length = Math.hypot(u - x, v - y);
  const cx = (x + u) / 2 - bend * (v - y) / length;
  const cy = (y + v) / 2 + bend * (u - x) / length;
  const offset = (a: number, b: number, radius: number) => {
    const t = radius / Math.hypot(cx - a, cy - b);
    return `${(a + t * (cx - a)).toFixed(2)} ${(b + t * (cy - b)).toFixed(2)}`;
  };
  const segment = bend ? `Q${cx} ${cy}` : "L";
  return `M${offset(x, y, r + 4)} ${segment} ${offset(u, v, s + 7)}`;
}

function makeView(layout: Layout) {
  const nodes = Object.entries(layout) as [Gene, Position][];
  const edges = links.flatMap(link => {
    const [a, b, sign] = link;
    // Leave the two long bypasses around SRY for the expanded view.
    if (layout === overview && b === "SOX9" && (a === "CBX2" || a === "NR5A1")) return [];
    const path = edgePath(link, layout);
    return path ? [{ a, b, sign, path }] : [];
  });
  return { nodes, edges };
}

const compact = makeView(overview);
const complete = makeView(network);

export default function DemoNetworkPreview({ className }: { className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const diagramId = useId();
  const { nodes, edges } = expanded ? complete : compact;
  const [hovered, setHovered] = useState<Gene | null>(null);
  const [focused, setFocused] = useState<Gene | null>(null);
  const active = hovered ?? focused;
  const related = (a: Gene, b: Gene) => a === active || b === active;
  const neighbours = new Set(edges.flatMap(({ a, b }) => related(a, b) ? [a, b] : []));
  return (
    <figure className={className} aria-label="Selected interactions from the demo reference network">
      <svg id={diagramId} viewBox="0 0 580 340" fill="none" className="block w-full" onPointerLeave={() => setHovered(null)}>
        <defs>
          <marker id="preview-arrow" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" viewBox="0 0 7 7" refX="6" refY="3.5" orient="auto">
            <path d="M0 0 7 3.5 0 7 1.6 3.5Z" fill={ink["+"]} />
          </marker>
          <marker id="preview-bar" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="12" viewBox="0 0 7 8" refX="5" refY="4" orient="auto">
            <path d="M5 0V8" stroke={ink["-"]} strokeWidth="1.8" />
          </marker>
          <linearGradient id="preview-blue" x2=".45" y2="1">
            <stop stopColor="#277da9" /><stop offset="1" stopColor="#16426c" />
          </linearGradient>
          <linearGradient id="preview-green" x2=".45" y2="1">
            <stop stopColor="#1fb2a1" /><stop offset="1" stopColor="#07766f" />
          </linearGradient>
        </defs>
        {edges.map(({ a, b, sign, path }) => (
          <path key={a + b} d={path} stroke={ink[sign]} markerEnd={sign === "+" ? "url(#preview-arrow)" : "url(#preview-bar)"}
            strokeWidth={related(a, b) ? 2.35 : 1.65} opacity={active ? related(a, b) ? 1 : 0.13 : 0.74}>
            <title>{`${a} ${sign === "+" ? "activates" : "represses"} ${b}`}</title>
          </path>
        ))}
        {nodes.map(([id, [x, y, r, dy, dx = 0]], index) => {
          const inside = r > 20;
          const fontSize = id === "CTNNB1" ? (expanded ? 13.5 : 15.5) : inside ? 20 : expanded ? 16 : 18;
          const color = teal.has(id) ? "#09897f" : "#236a98";
          return (
            <g key={id} transform={`translate(${x} ${y})`} opacity={active && !neighbours.has(id) ? .35 : 1}
              onPointerEnter={() => setHovered(id)} onPointerLeave={() => setHovered(null)}
              onFocus={() => setFocused(id)} onBlur={() => setFocused(null)}
              onKeyDown={event => {
                const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
                if (!delta) return;
                event.preventDefault();
                setHovered(null);
                const targets = event.currentTarget.parentElement?.querySelectorAll<SVGGElement>("g[tabindex]");
                targets?.[(index + delta + nodes.length) % nodes.length].focus();
              }}
              tabIndex={id === (focused ?? "SOX9") ? 0 : -1} role="img" aria-label={`${id}, ${edges.filter(({ a }) => a === id).length} outgoing and ${edges.filter(({ b }) => b === id).length} incoming links`}>
              <circle r={r + 9} fill="transparent" />
              {id === active && (
                <circle r={r + 5} stroke={color} strokeWidth="2" />
              )}
              <circle r={r} fill={teal.has(id) ? "url(#preview-green)" : "url(#preview-blue)"} stroke="#fff" strokeWidth="2.5" />
              <text x={dx} y={dy} dominantBaseline="central" fontSize={fontSize}
                data-label={inside ? undefined : expanded ? "detail" : "overview"}
                fontWeight={inside ? 700 : 600} textAnchor="middle" fill={inside ? "white" : "#23455b"}>{id}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:gap-x-5 font-medium text-slate-600">
        <span className="inline-flex items-center gap-1.5"><svg width="23" height="12" aria-hidden="true"><path d="M0 6H18" stroke={ink["+"]} strokeWidth="1.5"/><path d="M14 1L23 6L14 11Z" fill={ink["+"]}/></svg>Activation</span>
        <span className="inline-flex items-center gap-1.5"><svg width="23" height="12" aria-hidden="true"><path d="M0 6H21M21 0V12" stroke={ink["-"]} strokeWidth="1.8"/></svg>Repression</span>
        <button type="button" aria-controls={diagramId} aria-expanded={expanded} onClick={() => {
          setFocused(null);
          setHovered(null);
          setExpanded(!expanded);
        }} className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:underline underline-offset-4">
          {expanded ? "Simplify" : "Expand"}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path strokeLinecap="round" d={expanded ? "M2.5 8h11" : "M2.5 8h11M8 2.5v11"} />
          </svg>
        </button>
      </figcaption>
    </figure>
  );
}
