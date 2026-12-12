/**
 * The demo project's network as it opens, drawn as a still. The bundled
 * analysis never changes, so its layout is fixed here and the home page loads
 * no data. Colours match the network view: blue for TFs, yellow for other genes.
 */
const GENES: Record<string, [x: number, y: number, radius: number, isTF: boolean]> = {
  SOX9: [250, 108, 11.0, true],
  FOXL2: [80, 132, 8.1, true],
  SRY: [165, 112, 8.1, true],
  NR0B1: [243, 73, 6.1, true],
  NR5A1: [64, 94, 6.1, true],
  CBX2: [113, 59, 5.0, true],
  UGR: [187, 81, 5.0, false],
  DMRT1: [179, 140, 5.0, true],
  WT1pKTS: [110, 107, 5.0, false],
  DKK1: [210, 133, 5.0, false],
  WNT4: [244, 49, 4.1, false],
  GATA4: [104, 35, 4.1, true],
  AMH: [294, 89, 4.1, false],
  RSPO1: [18, 106, 4.1, false],
  FGF9: [290, 66, 4.1, false],
  CTNNB1: [73, 158, 3.0, false],
  WT1mKTS: [95, 12, 3.0, false],
  PGD2: [259, 136, 3.0, false],
  DHH: [302, 113, 3.0, false],
};

const LINKS: Array<[source: string, target: string]> = [
  ["FOXL2", "CTNNB1"], ["CBX2", "UGR"], ["SOX9", "DMRT1"], ["FOXL2", "WT1pKTS"],
  ["SRY", "DMRT1"], ["NR0B1", "WNT4"], ["SOX9", "DKK1"], ["FOXL2", "NR5A1"],
  ["GATA4", "WT1mKTS"], ["NR0B1", "AMH"], ["SRY", "DKK1"], ["NR5A1", "CBX2"],
  ["NR5A1", "RSPO1"], ["NR5A1", "WT1pKTS"], ["FOXL2", "RSPO1"], ["SOX9", "PGD2"],
  ["SOX9", "DHH"], ["SRY", "WT1pKTS"], ["DMRT1", "DKK1"], ["SOX9", "FGF9"],
  ["SOX9", "SRY"], ["SOX9", "WNT4"], ["SOX9", "AMH"], ["NR0B1", "UGR"],
  ["CBX2", "GATA4"], ["SRY", "UGR"], ["NR0B1", "FGF9"], ["FOXL2", "SRY"],
  ["FOXL2", "SOX9"],
];

const LABELS = ["SOX9", "FOXL2", "SRY", "NR0B1", "NR5A1"];

export default function DemoNetworkPreview({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 170" className={className} fill="none" aria-hidden="true">
      <g stroke="#c3ced8" strokeWidth="1.1">
        {LINKS.map(([source, target]) => (
          <line
            key={`${source}-${target}`}
            x1={GENES[source][0]}
            y1={GENES[source][1]}
            x2={GENES[target][0]}
            y2={GENES[target][1]}
          />
        ))}
      </g>
      {Object.entries(GENES).map(([gene, [x, y, radius, isTF]]) => (
        <circle key={gene} cx={x} cy={y} r={radius} fill={isTF ? "#7fa6db" : "#ebcb7a"} stroke="#f5fafc" strokeWidth="1.5" />
      ))}
      <g fill="#334155" fontSize="9.5" fontStyle="italic" textAnchor="middle" stroke="#f5fafc" strokeWidth="3" paintOrder="stroke">
        {LABELS.map((gene) => (
          <text key={gene} x={GENES[gene][0]} y={GENES[gene][1] - GENES[gene][2] - 5}>{gene}</text>
        ))}
      </g>
    </svg>
  );
}
