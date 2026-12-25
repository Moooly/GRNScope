"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import styles from "./overview.module.css";

const src = "/grnscope-analysis-overview.svg";
const panels = [
  {
    key: "All", title: "Analysis overview", bounds: [0, 0, 1500, 1060], chapter: "start",
    note: "Select a panel to see how GRNScope translates expression data into network predictions and evaluates them. The plots use the BEELINE simulation.",
  },
  {
    key: "A", title: "Single-cell expression", bounds: [8, 149, 462, 430], chapter: "sample",
    note: "Each row shows a model variable across 24 equal-count bins per lineage. Warm colors mark higher expression relative to that row’s mean. The scale saturates at ±2 standard deviations.",
  },
  {
    key: "B", title: "Inferred regulatory network", bounds: [470, 149, 560, 557], chapter: "network",
    note: "Follow each arrow from the predicted regulator to its target. Teal links match the reference in that direction. An unlisted link may still be biologically plausible. Outer bars count outgoing links.",
  },
  {
    key: "C", title: "Lineage dynamics", bounds: [1030, 149, 462, 430], chapter: "trajectory",
    note: "Slingshot assigns cells to one or both paths. Each curve below the embedding connects mean expression values in 24 equal-count bins ordered by pseudotime.",
  },
  {
    key: "D", title: "Agreement across methods", bounds: [8, 579, 462, 442], chapter: "comparison",
    note: "Bars count completed runs. Both axes use the same method order. Darker squares mean greater Jaccard overlap among up to 50 nonzero pairs by absolute weight. Pair order for undirected methods does not imply regulation.",
  },
  {
    key: "E", title: "Reference benchmarking", bounds: [470, 706, 560, 315], chapter: "benchmark",
    note: "Each method’s two values give the areas under its precision–recall and ROC curves. Dashed lines mark chance performance against 76 directed reference pairs after excluding self-links.",
  },
  {
    key: "F", title: "In silico perturbation", bounds: [1030, 579, 462, 442], chapter: "perturbation",
    note: "Arrows show predicted directions at sampled grid points. The bars compare mean expression changes and cell displacement magnitudes. These are simulated effects in the demo.",
  },
];

function Download() {
  return <a href={src} download="GRNScope-analysis-overview.svg" aria-label="Download analysis overview as SVG" title="Download SVG">
    <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2v11m-4-4 4 4 4-4M3 13v4h14v-4"/>
    </svg>
    <span>SVG</span>
  </a>;
}

export default function AnalysisOverview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(1);
  const panel = panels[selected];
  const [x, y, width, height] = panel.bounds;
  const drag = useRef<{ x: number; y: number } | null>(null);

  function select(index: number) {
    setSelected(index);
    setZoom(1);
    viewport.current?.scrollTo(0, 0);
  }

  function resize(factor: number) {
    const view = viewport.current;
    if (!view) return;
    const cx = (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth;
    const cy = (view.scrollTop + view.clientHeight / 2) / view.scrollHeight;
    setZoom(factor);
    requestAnimationFrame(() => view.scrollTo(cx * view.scrollWidth - view.clientWidth / 2, cy * view.scrollHeight - view.clientHeight / 2));
  }

  return <figure id="analysis-overview" className={styles.figure}>
    <figcaption className={styles.bar}>
      <strong>Analysis overview</strong>
      <Download/>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/>
        </svg>
        Expand
      </button>
    </figcaption>
    <button type="button" className={styles.preview} aria-label="Explore analysis overview panels" aria-describedby="overview-description" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Image src={src} width={1500} height={1060} unoptimized loading="eager"
        alt=""/>
    </button>
    <p className="sr-only" id="overview-description">
      The panels show expression patterns, an inferred network, lineage trajectories, method agreement,
      benchmark curves and predicted cell shifts using simulated BEELINE data. Open the viewer to read each panel’s explanation.
    </p>
    <dialog aria-labelledby="overview-title" ref={dialog} className={styles.viewer}
      onClose={() => select(0)} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className={styles.frame}>
        <div className={styles.bar}>
          <strong id="overview-title">Analysis overview</strong>
          <div role="group" aria-label="Figure zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom===1} onClick={() => resize(zoom-.5)}>−</button>
            <button type="button" aria-label="Fit to window" title="Fit to window" onClick={() => resize(1)}>{zoom*100}%</button>
            <button type="button" aria-label="Zoom in" disabled={zoom===4} onClick={() => resize(zoom+.5)}>+</button>
          </div>
          <Download/>
          <button type="button" aria-label="Close analysis overview" onClick={() => dialog.current?.close()}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="m4 4 12 12M4 16 16 4"/></svg>
          </button>
        </div>
        <div className={styles.controls} role="group" aria-label="Choose a panel">
          {panels.map(({key,title},i) => <button type="button" key={key} aria-pressed={i===selected}
            aria-label={i ? key+" · "+title : "All panels"} onClick={() => select(i)}>
            <b>{key}</b><span>{i ? title : "Overview"}</span>
          </button>)}
        </div>
        <div className={styles.viewport} ref={viewport} tabIndex={0} role="region" aria-label="Figure detail"
          data-zoomed={zoom > 1}
          onPointerDown={e => {
            if (e.pointerType !== "mouse" || e.button !== 0 || zoom === 1) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX + e.currentTarget.scrollLeft, y: e.clientY + e.currentTarget.scrollTop };
          }}
          onPointerMove={e => {
            if (drag.current) e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
          }}
          onLostPointerCapture={() => { drag.current = null; }}>
          <svg role="img" aria-label={panel.title} viewBox={panel.bounds.join(" ")}
            style={{ width: `min(${zoom*100}cqw, ${zoom*100*width/height}cqh)`, aspectRatio: width / height }}>
            <defs><clipPath id="overview-crop"><rect x={x} y={y} width={width} height={height}/></clipPath></defs>
            <image href={src} width="1500" height="1060" clipPath="url(#overview-crop)"/>
          </svg>
        </div>
        <div className={styles.legend} aria-live="polite">
          <p><strong>{panel.title}</strong> {panel.note}</p>
          <a href={"#"+panel.chapter} onClick={() => dialog.current?.close()}>{selected ? "Read chapter" : "Start tutorial"} →</a>
        </div>
      </div>
    </dialog>
  </figure>;
}
