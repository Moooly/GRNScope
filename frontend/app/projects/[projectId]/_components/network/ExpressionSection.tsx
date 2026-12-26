"use client";

import { useRef, useState } from "react";
import { downloadBlob, downloadSvg, downloadSvgPng } from "../../_lib/downloads";
import { useExpressionReport } from "../../_hooks/useExpressionReport";

const NO_TARGETS: string[] = [];
const BINS = 24, WIDTH = 340, HEIGHT = 158, LEFT = 38, RIGHT = 332, TOP = 12, BOTTOM = 116;
const short = (v: number) => Math.abs(v) < 0.001 ? "0" : String(Number(v.toPrecision(3)));

/** How strongly the cells express one gene, on its card. */
export default function ExpressionSection({ projectId, scope, gene, color }: {
  projectId: string;
  scope: string;
  gene: string;
  color: string;
}) {
  const { data, error, retry, exportCells } = useExpressionReport(projectId, scope, gene, NO_TARGETS);
  const figure = useRef<SVGSVGElement>(null);
  const [menu, setMenu] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async (what: "png" | "svg" | "csv") => {
    setMenu(false);
    setFailed(false);
    const name = `${gene}-expression.${what}`;
    try {
      if (what === "csv") downloadBlob(await exportCells(), name);
      else if (figure.current && what === "svg") downloadSvg(figure.current, name);
      else if (figure.current) await downloadSvgPng(figure.current, name);
    } catch { setFailed(true); }
  };

  const plot = () => {
    if (!data) return null;
    const low = Math.min(...data.expression), high = Math.max(...data.expression);
    const [x0, x1] = low === high ? [low - 0.5, high + 0.5] : [low, high];
    const bins = Array<number>(BINS).fill(0);
    data.expression.forEach(v => bins[Math.min(BINS - 1, Math.floor((v - x0) / (x1 - x0) * BINS))]++);
    const max = Math.max(...bins), slot = (RIGHT - LEFT) / BINS;
    const x = (v: number) => LEFT + (v - x0) / (x1 - x0) * (RIGHT - LEFT);
    const median = x(Math.min(x1, Math.max(x0, data.quantiles[2])));
    return <svg ref={figure} width="100%" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" fontFamily="Arial, Helvetica, sans-serif"
      aria-label={`Expression of ${gene} across cells. Median ${short(data.quantiles[2])}.`}>
      {[0, max].map(n => {
        const y = BOTTOM - n / max * (BOTTOM - TOP);
        return <g key={n}><path d={`M${LEFT} ${y}H${RIGHT}`} stroke={n ? "#e5e7eb" : "#1a1a1a"} strokeWidth={n ? 0.7 : 0.9} />
          <text x={LEFT - 6} y={y + 3.5} textAnchor="end" fontSize="10.5" fill="#5b6672">{n}</text></g>;
      })}
      {bins.map((n, i) => n > 0 && <rect key={i} x={LEFT + i * slot + 0.5} width={slot - 1} y={BOTTOM - n / max * (BOTTOM - TOP)} height={n / max * (BOTTOM - TOP)} fill={color}>
        <title>{`${short(x0 + i / BINS * (x1 - x0))}–${short(x0 + (i + 1) / BINS * (x1 - x0))}: ${n} cells`}</title>
      </rect>)}
      <path d={`M${median} ${TOP}V${BOTTOM}`} stroke="#1a1a1a" strokeDasharray="3 2.5"><title>Median</title></path>
      {[x0, (x0 + x1) / 2, x1].map((v, i) => <text key={i} x={x(v)} y={BOTTOM + 16} textAnchor={i === 0 ? "start" : i === 1 ? "middle" : "end"} fontSize="10.5" fill="#5b6672">{short(v)}</text>)}
      <text x={(LEFT + RIGHT) / 2} y={BOTTOM + 34} textAnchor="middle" fontSize="11" fill="#5b6672">{data.label}</text>
      <text transform={`translate(10 ${(TOP + BOTTOM) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill="#5b6672">Cells</text>
    </svg>;
  };

  return <section className="tp-section tp-expression">
    <div className="tp-section-head"><h4>Expression across cells</h4>
      {data && <button type="button" className="ed-download" aria-label={`Download ${gene} expression`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(v => !v)}>↓</button>}
      {menu && <div className="tp-figure-pop" role="menu">
        {(["png", "svg", "csv"] as const).map(what => <button key={what} type="button" role="menuitem" onClick={() => void save(what)}>{what.toUpperCase()}</button>)}
      </div>}
    </div>
    <div className="tp-expression-plot">
      {data ? plot() : error
        ? <p className="tp-empty" role="alert">{error} <button type="button" className="tp-link" onClick={retry}>Try again</button></p>
        : <p className="tp-empty" role="status">Loading expression…</p>}
    </div>
    {data && <p className="tp-empty">Detected in {Math.round(data.nonzero / data.cells * 100)}% of {data.cells.toLocaleString()} cells. The dashed line marks the median.
      {data.ids.length < data.cells && ` The plot shows a sample of ${data.ids.length.toLocaleString()} cells.`}</p>}
    {failed && <p className="tp-empty" role="alert">Could not download the file. Try again.</p>}
  </section>;
}
