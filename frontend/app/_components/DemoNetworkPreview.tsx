/** Static illustration of the bundled demo. No graph library or data request on home. */
const GENES: Record<string, [x: number, y: number, radius: number, isTF: boolean]> = {
  SOX9: [373, 183, 24, true],
  FOXL2: [126, 218, 19, true],
  SRY: [242, 158, 18, true],
  NR0B1: [339, 79, 14, true],
  NR5A1: [66, 130, 14, true],
  CBX2: [161, 75, 13, true],
  UGR: [252, 39, 9, false],
  DMRT1: [252, 278, 13, true],
  WT1pKTS: [156, 150, 10, false],
  DKK1: [300, 218, 9, false],
  WNT4: [411, 29, 9, false],
  GATA4: [93, 51, 10, true],
  AMH: [497, 151, 10, false],
  RSPO1: [24, 218, 9, false],
  FGF9: [464, 79, 9, false],
  CTNNB1: [80, 300, 8, false],
  WT1mKTS: [27, 79, 7, false],
  PGD2: [416, 305, 8, false],
  DHH: [503, 243, 8, false],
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

// Place the labels in open space, clear of the edges at every scale.
const LABELS: Record<string, [number, number]> = {
  NR5A1: [58, 100], CBX2: [164, 45], NR0B1: [327, 47],
  FOXL2: [137, 263], SRY: [213, 125], SOX9: [357, 237], DMRT1: [250, 318],
};

export default function DemoNetworkPreview({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 532 340" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="tf" x2=".55" y2="1">
          <stop stopColor="#389cd0" />
          <stop offset="1" stopColor="#0a5b99" />
        </linearGradient>
        <linearGradient id="gene" x2=".55" y2="1">
          <stop stopColor="#50d5be" />
          <stop offset="1" stopColor="#0a9d97" />
        </linearGradient>
      </defs>
      <g stroke="#84acbb" strokeWidth="1.6">
        {LINKS.map(([source, target]) => {
          const [x, y] = GENES[source];
          const [tx, ty] = GENES[target];
          const bend = source === "FOXL2" && target === "SOX9" ? 94 : 0;
          return (
            <path key={source + target} d={`M${x} ${y} Q${(x + tx) / 2} ${(y + ty) / 2 + bend} ${tx} ${ty}`} />
          );
        })}
      </g>
      {Object.entries(GENES).map(([gene, [x, y, radius, isTF]]) => (
        <g key={gene} transform={`translate(${x} ${y})`}>
          {radius >= 13 && (
            <circle r={radius * 1.48} fill="#0085b2" fillOpacity=".08" stroke="#0085b2" strokeOpacity=".2" />
          )}
          <circle r={radius} fill={isTF ? "url(#tf)" : "url(#gene)"} stroke="white" strokeWidth="2.5" />
        </g>
      ))}
      <g fill="#244662" fontSize="16" fontWeight="600" textAnchor="middle" stroke="#f0f9fb" strokeWidth="4" paintOrder="stroke">
        {Object.entries(LABELS).map(([gene, [x, y]]) => (
          <text key={gene} x={x} y={y}>{gene}</text>
        ))}
      </g>
    </svg>
  );
}
