"use client";

import { useState } from "react";

// Curated subgraph of public/samples/sample_ground_truth_network.csv.
// Coordinates and arc offsets are editorial, independent of the analysis layout.
const genes = {
  UGR:    [37, 132, 8, 0, -17],
  CBX2:   [110, 61, 11, -5, -21],
  GATA4:  [50, 225, 10, -3, 29],
  NR5A1:  [136, 268, 13, -4, 34],
  SRY:    [174, 156, 28, 0, 0],
  DKK1:   [222, 44, 9, 0, -19],
  DMRT1:  [258, 290, 11, 0, 31],
  SOX9:   [311, 161, 36, 0, 0],
  PGD2:   [327, 54, 9, 0, -20],
  FGF9:   [393, 97, 10, 2, -21],
  DHH:    [338, 231, 8, 0, 25],
  WNT4:   [487, 68, 18, 2, -29],
  CTNNB1: [476, 172, 13, 40, 27],
  FOXL2:  [441, 276, 19, 0, 38],
  RSPO1:  [522, 111, 8, 11, 37],
} satisfies Record<string, [number, number, number, number, number]>;

type Gene = keyof typeof genes;
type Link = [Gene, Gene, "+" | "-", number?];
const links: Link[] = [
  ["UGR", "CBX2", "+"], ["UGR", "GATA4", "+"], ["UGR", "NR5A1", "+", -22],
  ["CBX2", "NR5A1", "+", 45], ["CBX2", "SRY", "+"], ["CBX2", "SOX9", "+", -37],
  ["NR5A1", "GATA4", "+"], ["GATA4", "SRY", "+"], ["NR5A1", "SRY", "+"],
  ["NR5A1", "SOX9", "+", -9], ["SRY", "DKK1", "+"], ["SRY", "DMRT1", "+"],
  ["SRY", "SOX9", "+", -34], ["SOX9", "SRY", "+", -34],
  ["SOX9", "DMRT1", "+"], ["SOX9", "DKK1", "+"], ["SOX9", "DHH", "+"],
  ["SOX9", "PGD2", "+", -26], ["PGD2", "SOX9", "+", -26],
  ["FGF9", "SOX9", "+", -17], ["SOX9", "FGF9", "+", -17],
  ["WNT4", "RSPO1", "+"], ["WNT4", "CTNNB1", "+"], ["RSPO1", "CTNNB1", "+"],
  ["CTNNB1", "FOXL2", "+"], ["WNT4", "FOXL2", "+"],
  ["WNT4", "FGF9", "-"], ["SOX9", "CTNNB1", "-", -16], ["CTNNB1", "SOX9", "-", -16],
  ["SOX9", "FOXL2", "-", -26], ["FOXL2", "SOX9", "-", -26],
  ["FOXL2", "DMRT1", "-", -23], ["DMRT1", "FOXL2", "-", -23],
];

const ink = { "+": "#377398", "-": "#b0543c" };
const ids = Object.keys(genes) as Gene[];

function edgePath([source, target, , bend = 0]: Link) {
  const [x, y, r] = genes[source], [u, v, s] = genes[target];
  // Route the outer link around the two labels at the right edge.
  if (source === "WNT4" && target === "FOXL2") return "M507 66 C599 70 587 261 465 274";
  const length = Math.hypot(u - x, v - y);
  const cx = (x + u) / 2 - bend * (v - y) / length;
  const cy = (y + v) / 2 + bend * (u - x) / length;
  const offset = (a: number, b: number, radius: number) => {
    const t = radius / Math.hypot(cx - a, cy - b);
    return `${(a + t * (cx - a)).toFixed(2)} ${(b + t * (cy - b)).toFixed(2)}`;
  };
  return `M${offset(x, y, r + 2)} Q${cx} ${cy} ${offset(u, v, s + 5)}`;
}

const paths = links.map(edgePath);

export default function DemoNetworkPreview({ className }: { className?: string }) {
  const [hovered, setHovered] = useState<Gene | null>(null);
  const [focused, setFocused] = useState<Gene | null>(null);
  const active = hovered ?? focused;
  const related = (a: Gene, b: Gene) => a === active || b === active;
  const neighbours = new Set(links.filter(([a, b]) => related(a, b)).flatMap(([a, b]) => [a, b]));
  return (
    <figure className={className} aria-label="Selected interactions from the demo reference network">
      <svg viewBox="0 0 580 354" fill="none" className="block w-full" onPointerLeave={() => setHovered(null)}>
        <defs>
          <marker id="preview-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0 0 7 3.5 0 7 1.6 3.5Z" fill={ink["+"]} />
          </marker>
          <marker id="preview-bar" markerWidth="7" markerHeight="8" refX="5" refY="4" orient="auto">
            <path d="M5 0V8" stroke={ink["-"]} strokeWidth="1.8" />
          </marker>
          <linearGradient id="preview-blue" x2=".45" y2="1">
            <stop stopColor="#277da9" /><stop offset="1" stopColor="#16426c" />
          </linearGradient>
          <linearGradient id="preview-green" x2=".45" y2="1">
            <stop stopColor="#1fb2a1" /><stop offset="1" stopColor="#07766f" />
          </linearGradient>
        </defs>
        {links.map(([a, b, sign], i) => (
          <path key={a + b} d={paths[i]} stroke={ink[sign]} markerEnd={sign === "+" ? "url(#preview-arrow)" : "url(#preview-bar)"}
            strokeWidth={related(a, b) ? 2.1 : 1.48} opacity={active ? related(a, b) ? 1 : 0.12 : 0.79}>
            <title>{`${a} ${sign === "+" ? "activates" : "represses"} ${b}`}</title>
          </path>
        ))}
        {ids.map((id, index) => {
          const [x, y, r, dx, dy] = genes[id];
          const hub = r > 20;
          const teal = id === "WNT4" || links.some(([source, target]) => source === "WNT4" && target === id);
          const color = teal ? "#09897f" : "#236a98";
          return (
            <g key={id} transform={`translate(${x} ${y})`} opacity={active && !neighbours.has(id) ? .35 : 1}
              onPointerEnter={() => setHovered(id)} onPointerLeave={() => setHovered(null)}
              onFocus={() => setFocused(id)} onBlur={() => setFocused(null)}
              onKeyDown={event => {
                const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
                if (!delta) return;
                event.preventDefault();
                setHovered(null);
                const nodes = event.currentTarget.parentElement?.querySelectorAll<SVGGElement>("g[tabindex]");
                nodes?.[(index + delta + ids.length) % ids.length].focus();
              }}
              tabIndex={id === (focused ?? "SOX9") ? 0 : -1} role="img" aria-label={`${id}, ${links.filter(([a]) => a === id).length} outgoing and ${links.filter(([, b]) => b === id).length} incoming links`}>
              <circle r={r + 9} fill="transparent" />
              {(r > 12 || id === active) && (
                <circle r={r + (hub ? 10 : 6)} fill={color} fillOpacity=".075" stroke={color} strokeOpacity={id === active ? 1 : .28} />
              )}
              <circle r={r} fill={teal ? "url(#preview-green)" : "url(#preview-blue)"} stroke="#fff" strokeWidth="2.4" />
              <text x={dx} y={dy || 6} fontSize={hub ? 18 : 16} fontWeight={hub || r > 12 ? 700 : 580} textAnchor="middle"
                fill={hub ? "white" : "#193c53"} stroke={hub ? "none" : "#eff9fa"} strokeWidth="4" paintOrder="stroke">{id}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium text-slate-600">
        <span className="font-semibold text-ink">Demo network</span>
        <span className="inline-flex items-center gap-1.5"><svg width="23" height="12" aria-hidden="true"><path d="M0 6H18" stroke={ink["+"]} strokeWidth="1.5"/><path d="M14 1L23 6L14 11Z" fill={ink["+"]}/></svg>Activation</span>
        <span className="inline-flex items-center gap-1.5"><svg width="23" height="12" aria-hidden="true"><path d="M0 6H21M21 0V12" stroke={ink["-"]} strokeWidth="1.8"/></svg>Repression</span>
      </figcaption>
    </figure>
  );
}
