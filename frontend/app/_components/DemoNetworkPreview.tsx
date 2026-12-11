/**
 * The demo project's network as it opens: the same genes, edges, signs and
 * layout, drawn as a still. The bundled analysis never changes, so the home
 * page loads no data for it. Colours match the network view: blue for TFs,
 * yellow for other genes; arrowheads activate, bars repress.
 */
type Side = "left" | "right" | "above" | "below";
const GENES: Record<string, [x: number, y: number, radius: number, isTF: boolean, name: Side]> = {
  SOX9: [692, 381, 27, true, "below"],
  FOXL2: [265, 458, 20, true, "left"],
  SRY: [480, 395, 20, true, "below"],
  NR0B1: [675, 266, 16, true, "left"],
  NR5A1: [224, 336, 16, true, "above"],
  CBX2: [349, 223, 13, true, "left"],
  UGR: [535, 294, 13, false, "above"],
  DMRT1: [515, 483, 13, true, "below"],
  WT1pKTS: [342, 377, 13, false, "above"],
  DKK1: [593, 462, 13, false, "right"],
  WNT4: [679, 191, 11, false, "right"],
  GATA4: [326, 144, 11, true, "right"],
  AMH: [803, 319, 11, false, "right"],
  RSPO1: [109, 374, 11, false, "below"],
  FGF9: [794, 245, 11, false, "right"],
  CTNNB1: [248, 542, 9, false, "right"],
  WT1mKTS: [303, 70, 9, false, "right"],
  PGD2: [716, 471, 9, false, "right"],
  DHH: [824, 397, 9, false, "right"],
};

const ACTIVATIONS = [
  "FOXL2 CTNNB1", "CBX2 UGR", "SOX9 DMRT1", "SRY DMRT1", "NR0B1 WNT4", "SOX9 DKK1",
  "GATA4 WT1mKTS", "SRY DKK1", "NR5A1 CBX2", "NR5A1 WT1pKTS", "FOXL2 RSPO1", "SOX9 PGD2",
  "SOX9 DHH", "SRY WT1pKTS", "DMRT1 DKK1", "SOX9 FGF9", "SOX9 SRY", "CBX2 GATA4",
];
const REPRESSIONS = [
  "FOXL2 WT1pKTS", "FOXL2 NR5A1", "NR0B1 AMH", "NR5A1 RSPO1", "SOX9 WNT4", "SOX9 AMH",
  "NR0B1 UGR", "SRY UGR", "NR0B1 FGF9", "FOXL2 SRY", "FOXL2 SOX9",
];

export const DEMO_SUMMARY = `${Object.keys(GENES).length} genes · ${ACTIVATIONS.length + REPRESSIONS.length} regulatory edges · 13 methods`;

function Edge({ pair, represses }: { pair: string; represses: boolean }) {
  const [from, to] = pair.split(" ").map((gene) => GENES[gene]);
  const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
  const ux = dx / length, uy = dy / length;
  const start = from[2] + 5, end = length - to[2] - 6;
  const at = (along: number, across = 0) =>
    `${(from[0] + ux * along - uy * across).toFixed(1)} ${(from[1] + uy * along + ux * across).toFixed(1)}`;
  return represses ? (
    <path d={`M${at(start)}L${at(end)}M${at(end, -7)}L${at(end, 7)}`} />
  ) : (
    <>
      <path d={`M${at(start)}L${at(end - 10)}`} />
      <path d={`M${at(end)}L${at(end - 14, -6)}L${at(end - 14, 6)}Z`} fill="#9aa5b1" stroke="none" />
    </>
  );
}

const NAME_POSITION: Record<Side, (r: number) => [dx: number, dy: number, anchor: "start" | "middle" | "end"]> = {
  right: (r) => [r + 6, 7, "start"],
  left: (r) => [-r - 6, 7, "end"],
  above: (r) => [0, -r - 8, "middle"],
  below: (r) => [0, r + 22, "middle"],
};

export default function DemoNetworkPreview({ className }: { className?: string }) {
  return (
    <svg viewBox="40 44 870 518" className={className} fill="none" aria-hidden="true">
      <g stroke="#9aa5b1" strokeWidth="2">
        {ACTIVATIONS.map((pair) => <Edge key={pair} pair={pair} represses={false} />)}
        {REPRESSIONS.map((pair) => <Edge key={pair} pair={pair} represses />)}
      </g>
      {Object.entries(GENES).map(([gene, [x, y, radius, isTF]]) => (
        <circle key={gene} cx={x} cy={y} r={radius} fill={isTF ? "#7fa6db" : "#ebcb7a"} />
      ))}
      <g fill="#2b3638" fontSize="20" fontStyle="italic" fontFamily="Arial, Helvetica, sans-serif" stroke="#ffffff" strokeWidth="5" strokeLinejoin="round" paintOrder="stroke">
        {Object.entries(GENES).map(([gene, [x, y, radius, , side]]) => {
          const [dx, dy, anchor] = NAME_POSITION[side](radius);
          return <text key={gene} x={x + dx} y={y + dy} textAnchor={anchor}>{gene}</text>;
        })}
      </g>
    </svg>
  );
}
