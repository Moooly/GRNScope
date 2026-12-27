"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { NetworkEdge, NetworkNode } from "../networkGraphTypes";
import { hasDirection } from "../networkVisualEncoding";
import { PALETTES, DEFAULT_PALETTE, type Palette, type PaletteName } from "./theme";
import { nodeDegrees } from "./model";
import EdgeDistributions from "./EdgeDistributions";
import ExpressionSection from "./ExpressionSection";
import PathwaysSection from "./PathwaysSection";
import { DIRECTION_TIE, predictionStrength } from "./encoding";
import { LITERATURE_HELP, LITERATURE_LABELS, literatureCells, literatureHead, literatureRank, pubmedLink, type LiteratureIndex, type LiteratureReport, type LiteratureResult } from "./literature";

/**
 * The side panel of the network: a soft sheet in the same card as the figure
 * that answers whatever was last touched. Nothing selected → an Overview (with
 * the full Links and Genes tables one tab away); a gene selected → its gene
 * card; a link selected → its link card. Hovering any link row focuses that
 * link on the canvas; the figure's link filter sits at the top of the sheet.
 */
type Props = {
  projectId?: string;
  /** The cells the network was inferred from. */
  scope?: string;
  edges: NetworkEdge[];
  nodes: NetworkNode[];
  methodCount: number;
  selectedGene: string | null;
  selectedEdgeKey: string | null;
  onSelectGene: (id: string | null) => void;
  onSelectEdge: (key: string | null) => void;
  onHoverEdge: (key: string | null) => void;
  /** A group of links to emphasise together on the canvas (a histogram segment). */
  onHighlightEdges?: (keys: string[] | null) => void;
  onHide: () => void;
  /** The figure's link filter, shown at the top of the sheet. */
  filter?: ReactNode;
  palette?: PaletteName;
  /** A layout can supply its own overview while sharing tables and detail cards. */
  overviewContent?: ReactNode;
  contextHeader?: ReactNode;
  contextKey?: string;
  onOverview?: () => void;
  edgeHoverHint?: boolean;
  onExportFigure?: (figure: SVGSVGElement | null) => void;
  /** Known links; the column and card section appear only when present. */
  literature?: LiteratureIndex | null;
  literatureByKey?: Map<string, LiteratureResult> | null;
  /** The literature filter: in full on the Edges tab, never above a card. */
  literatureBar?: (full: boolean) => ReactNode;
  /** The list that opens a community, at the top of the overview. */
  communities?: ReactNode;
  /** Communities, density and motifs, shown at the end of the overview. */
  structure?: ReactNode;
};

type View = "overview" | "links" | "genes";
type LinkKey = "regulator" | "target" | "evidence" | "confidence" | "methods" | "literature";
type GeneKey = "gene" | "targets" | "regulators" | "unknown" | "total";
type Row = { edge: NetworkEdge; regulator: string; target: string; directed: boolean };
type GeneRow = { id: string; tf: boolean; targets: number; regulators: number; unknown: number; total: number };
const MOBILE_ROWS = "(max-width: 720px)"; // Matches networkWorkspace.css
const OVERSCAN = 8;

function tableSpacer(count: number, columns: number, rowHeight: number) {
  return count > 0 ? <tr aria-hidden="true"><td colSpan={columns} style={{ height: count * rowHeight, padding: 0 }} /></tr> : null;
}

const pct = (v: number | null | undefined) => typeof v === "number" && Number.isFinite(v) ? `${Math.round(v * 100)}%` : "—";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function orient(edge: NetworkEdge): Row {
  const directed = hasDirection(edge);
  const reversed = directed && edge.direction === -1;
  return { edge, directed, regulator: reversed ? edge.target : edge.source, target: reversed ? edge.source : edge.target };
}

function csv(rows: string[][]) {
  return rows.map(r => r.map(v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(",")).join("\n");
}

/** A solid gene mark matching its fill on the network canvas. */
export function GeneGlyph({ tf, size = 14, T }: { tf: boolean; size?: number; T: Palette }) {
  const r = size / 2;
  return <svg width={size} height={size} aria-hidden="true"><circle cx={r} cy={r} r={r} fill={tf ? T.tf : T.node} /></svg>;
}

function NetworkTablePanel({ projectId, scope, edges, nodes, methodCount, selectedGene, selectedEdgeKey, onSelectGene, onSelectEdge, onHoverEdge, onHighlightEdges, onHide, filter, palette = DEFAULT_PALETTE, overviewContent, contextHeader, contextKey, onOverview, edgeHoverHint = true, onExportFigure, literature = null, literatureByKey = null, literatureBar, communities, structure }: Props) {
  const T = PALETTES[palette];
  const [view, setView] = useState<View>("overview");
  const [linkSort, setLinkSort] = useState<{ key: LinkKey; desc: boolean }>({ key: "evidence", desc: true });
  const [geneSort, setGeneSort] = useState<{ key: GeneKey; desc: boolean }>({ key: "total", desc: true });
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const filterText = deferredSearch.trim().toLowerCase();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [rowHeight, setRowHeight] = useState(36);
  const [firstRow, setFirstRow] = useState(0);
  useEffect(() => {
    const mobile = window.matchMedia?.(MOBILE_ROWS);
    if (!mobile) return;
    const update = () => {
      const height = mobile.matches ? 44 : 36;
      setRowHeight(height);
      setFirstRow(Math.floor((bodyRef.current?.scrollTop ?? 0) / height));
    };
    update();
    mobile.addEventListener("change", update);
    return () => mobile.removeEventListener("change", update);
  }, []);
  const [viewportHeight, setViewportHeight] = useState(600);
  // An edge opened from a gene's list goes back to that gene.
  const [openedFrom, setOpenedFrom] = useState<{ edge: string; gene: string } | null>(null);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setViewportHeight(body.clientHeight));
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const tfOf = useMemo(() => new Map(nodes.map(n => [n.id, n.isTF])), [nodes]);
  const degrees = useMemo(() => nodeDegrees(edges), [edges]);
  const anyDirected = useMemo(() => edges.some(hasDirection), [edges]);
  const selectedEdge = selectedEdgeKey ? edges.find(e => e.key === selectedEdgeKey) ?? null : null;
  const allRows = useMemo(() => edges.map(orient), [edges]);
  const byEvidence = useMemo(() => [...allRows].sort((a, b) => b.edge.score - a.edge.score), [allRows]);
  const rows = useMemo(() => {
    if (linkSort.key === "evidence" && linkSort.desc) return byEvidence;
    const value = (r: Row): number | string => linkSort.key === "regulator" ? r.regulator : linkSort.key === "target" ? r.target
      : linkSort.key === "evidence" ? r.edge.score : linkSort.key === "confidence" ? (r.edge.bootstrapVerified ? r.edge.confidence : -1)
      : linkSort.key === "literature" ? (literatureByKey?.has(r.edge.key) ? literatureRank(literatureByKey.get(r.edge.key)!) : -1) : r.edge.count;
    return [...allRows].sort((a, b) => {
      const x = value(a), y = value(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return (linkSort.desc ? -c : c) || b.edge.score - a.edge.score;
    });
  }, [allRows, byEvidence, linkSort, literatureByKey]);

  const genes: GeneRow[] = useMemo(() => {
    const list = nodes.map(n => ({ id: n.id, tf: n.isTF, targets: degrees.out.get(n.id) ?? 0, regulators: degrees.in.get(n.id) ?? 0, unknown: degrees.unknown.get(n.id) ?? 0, total: degrees.all.get(n.id) ?? 0 }));
    const k = geneSort.key;
    return list.sort((a, b) => {
      const c = k === "gene" ? a.id.localeCompare(b.id) : a[k] - b[k];
      return (geneSort.desc ? -c : c) || a.id.localeCompare(b.id);
    });
  }, [nodes, degrees, geneSort]);
  const anyUnknown = useMemo(() => genes.some(g => g.unknown > 0), [genes]);
  const matchingRows = useMemo(() => filterText ? rows.filter(row =>
    row.regulator.toLowerCase().includes(filterText) || row.target.toLowerCase().includes(filterText)) : rows, [rows, filterText]);
  const matchingGenes = useMemo(() => filterText ? genes.filter(gene =>
    gene.id.toLowerCase().includes(filterText)) : genes, [genes, filterText]);

  // A new card starts at its top, and a row that vanished with the old view
  // must not keep its link focused on the canvas.
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    onHoverEdge(null);
  }, [selectedGene, selectedEdgeKey, view, search, contextKey, onHoverEdge]);

  const sortLink = (key: LinkKey) => setLinkSort(s => ({ key, desc: s.key === key ? !s.desc : key !== "regulator" && key !== "target" }));
  const sortGene = (key: GeneKey) => setGeneSort(s => ({ key, desc: s.key === key ? !s.desc : key !== "gene" }));
  const arrow = (on: boolean, desc: boolean) => on ? <span aria-hidden="true">{desc ? " ↓" : " ↑"}</span> : null;

  const glyph = (r: Row, width = 22) => signGlyph(r.edge.sign, r.directed, width);
  const signGlyph = (sign: number, directed: boolean, w = 22) => {
    // Same scheme as the network: tip = sign, dashed = direction unknown.
    const col = "#3f4850", dash = directed ? undefined : "3 2.5";
    const what = `${sign === 1 ? "activates" : sign === -1 ? "represses" : "sign unknown"}${directed ? "" : ", direction unknown"}`;
    if (sign === -1) return <svg className="tp-glyph" width={w} height="10" aria-label={what}><path d={`M1 5H${w - 2}`} stroke={col} strokeWidth="1.4" strokeDasharray={dash}/><path d={`M${w - 2} .5V9.5`} stroke={col} strokeWidth="1.8"/></svg>;
    if (sign === 1) return <svg className="tp-glyph" width={w} height="10" aria-label={what}><path d={`M1 5H${w - 7}`} stroke={col} strokeWidth="1.4" strokeDasharray={dash}/><path d={`M${w - 8} 1.2L${w - 1} 5L${w - 8} 8.8Z`} fill={col}/></svg>;
    return <svg className="tp-glyph" width={w} height="10" aria-label={what}><path d={`M1 5H${w - 1}`} stroke={col} strokeWidth="1.4" strokeDasharray={dash}/></svg>;
  };
  const gene = (id: string, strong = false) => <span className={`tp-gene${strong ? " is-strong" : ""}`}>
    <i className="tp-dot" style={{ background: tfOf.get(id) ? T.tf : T.node }} aria-label={tfOf.get(id) ? "transcription factor" : "other gene"} /><em>{id}</em>
  </span>;
  const geneGlyph = (id: string, size = 14) => <GeneGlyph tf={!!tfOf.get(id)} size={size} T={T} />;
  // Evidence bar: most links sit high on the 0–1 scale, so the bar starts at
  // 0.4 to keep differences visible; the number stays exact.
  const evidence = (v: number, width = 56) => <span className="tp-ev">
    <span className="tp-track" style={{ width }}><span className="tp-fill" style={{ width: Math.round(Math.max(0.04, Math.min(1, (v - 0.4) / 0.6)) * width) }} /></span>
    <span className="tp-num">{v.toFixed(3)}</span>
  </span>;
  const methodSupport = (count: number) => <span className="tp-num" aria-label={`${count} of ${methodCount} methods`} title={`${count} of ${methodCount} methods`}>
    {count.toLocaleString()}
  </span>;
  const confidence = (e: NetworkEdge) => e.bootstrapVerified
    ? <span className="tp-num" style={{ opacity: e.confidence >= 0.9 ? 1 : e.confidence >= 0.6 ? 0.7 : 0.45 }}>{pct(e.confidence)}</span>
    : <span className="tp-num tp-muted">—</span>;
  const reported = (key: string) => {
    const result = literatureByKey?.get(key);
    if (!result) return null;
    return <span className={`tp-lit-tag is-${result.status}`} title={`${LITERATURE_HELP[result.status]}${result.opposite ? ". The reported effect is the opposite of this one" : ""}`}>
      {LITERATURE_LABELS[result.status]}{result.opposite && <span role="img" aria-label="opposite effect reported"> ≠</span>}
    </span>;
  };
  const rowEvents = (r: Row) => ({
    "data-key": r.edge.key,
    onMouseEnter: () => onHoverEdge(r.edge.key),
    onClick: () => onSelectEdge(r.edge.key === selectedEdgeKey ? null : r.edge.key),
    title: `${r.regulator} → ${r.target}\nDirection: ${r.directed ? `resolved (${pct(r.edge.directionConfidence)} agreement)` : "not resolved"}\nMethods: ${r.edge.supportingAlgorithms.join(", ") || "—"}`,
  });

  const download = (what: "links" | "genes", subset?: Row[], name?: string) => {
    const data = what === "links"
      ? [["regulator", "target", "effect", "direction_resolved", "evidence", "bootstrap_confidence", "methods", "method_names", ...(literature ? literatureHead(literature) : [])],
         ...(subset ?? matchingRows).map(r => [r.regulator, r.target, r.edge.sign === 1 ? "activation" : r.edge.sign === -1 ? "repression" : "unknown", r.directed ? "yes" : "no", r.edge.score.toFixed(3), r.edge.bootstrapVerified ? r.edge.confidence.toFixed(3) : "", String(r.edge.count), r.edge.supportingAlgorithms.join(";"), ...(literature ? literatureCells(literature.lookup(r.edge)).map(String) : [])])]
      : [["gene", "transcription_factor", "targets", "regulators", "direction_unknown", "total_edges"], ...matchingGenes.map(g => [g.id, g.tf ? "yes" : "no", String(g.targets), String(g.regulators), String(g.unknown), String(g.total)])];
    const url = URL.createObjectURL(new Blob([csv(data)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `network-${name ?? what}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const stat = (value: ReactNode, label: ReactNode, help?: string) => <div className="tp-stat" title={help}><b>{value}</b><span>{label}</span></div>;
  // ---- Literature ------------------------------------------------------
  const papers = (report: LiteratureReport) => {
    const link = pubmedLink(report);
    return link && <p><a href={link.url} target="_blank" rel="noreferrer">{link.label}</a></p>;
  };
  const reportText = (report: LiteratureReport) => <><em>{(report.human ?? report).regulator}</em> {report.sign === "activation" ? "activates" : report.sign === "repression" ? "represses" : "regulates"} <em>{(report.human ?? report).target}</em></>;
  /** Does published work agree? The answer first, then the papers. */
  const literatureSection = (e: NetworkEdge) => {
    const result = literatureByKey?.get(e.key);
    if (!result || !literature) return null;
    const [best, second] = result.reports;
    const other = second ?? result.reverse;
    const agrees = best && !result.opposite && e.sign !== 0 && best.sign === (e.sign === 1 ? "activation" : "repression");
    return <section className="tp-section">
      <div className="tp-section-head"><h4>Published papers</h4>{reported(e.key)}</div>
      <div className="tp-lit-card">
        {best ? <>
          <p className="tp-lit-answer">{best.papers ? plural(best.papers, "paper") : "A curated database"} {best.papers === 1 || !best.papers ? "reports" : "report"} that {best.human ? "human " : ""}{reportText(best)}.</p>
          {best.human && <p>Matched from your mouse genes, so papers may not be about mouse.</p>}
          {result.opposite ? <p className="tp-lit-warn">This is the opposite effect to your network.</p>
            : best.sign === "mixed" ? <p>Papers disagree on whether it activates or represses.</p>
            : best.sign === "unknown" ? <p>The effect is not stated.</p>
            : agrees ? <p>Same effect as your network.</p> : null}
          {best.tier === "limited" && <p>Found automatically in one paper, so read it before relying on it.</p>}
          {papers(best)}
        </> : result.status === "absent" ? <>
          <p className="tp-lit-answer">No published report found.</p>
          <p>The edge may still be real.</p>
        </> : <p className="tp-lit-answer">{result.why}</p>}
        {(best || other) && <details key={e.key}>
          <summary>{best ? "Sources and notes" : "The other direction is reported"}</summary>
          <div>
            {best && <p>Listed by {best.sources.join(", ")}.</p>}
            {other && <><p>{best ? "The other direction is also reported: " : ""}{reportText(other)} ({other.papers ? plural(other.papers, "paper") : other.sources.join(", ")}).</p>{papers(other)}</>}
            {(best?.family || other?.family) && <p>These papers name NF-κB in general, not this subunit.</p>}
            <p>From <a href={literature.database.url} target="_blank" rel="noreferrer">{literature.database.name}</a>. Papers may study other tissues or conditions.{literature.orthologs && <> Mouse genes were matched to human genes with <a href={literature.orthologs.url} target="_blank" rel="noreferrer">{literature.orthologs.name}</a>.</>}</p>
          </div>
        </details>}
      </div>
    </section>;
  };

  // ---- Link card -------------------------------------------------------
  const linkCard = (e: NetworkEdge) => {
    const r = orient(e);
    const strength = predictionStrength(e);
    const effect = e.sign === 1 ? "activation" : "repression";
    const verb = e.sign === 1 ? "activate" : e.sign === -1 ? "repress" : "regulate";
    const states = { activate: "activates", repress: "represses", regulate: "regulates" }[verb];
    const claim = strength === "Strong" ? states : strength === "Moderate" ? `probably ${states}` : `may ${verb}`;
    // Most repeat runs that gave an effect gave the other one.
    const split = e.sign !== 0 && e.signConfidence !== null && e.signConfidence < 0.5;
    const tie = r.directed && (e.directionConfidence ?? 1) < DIRECTION_TIE;
    return <div className="tp-card">
      <div>
        <div className="tp-link-head">
          <button type="button" onClick={() => onSelectGene(r.regulator)} title={`Open ${r.regulator}`}>{geneGlyph(r.regulator, 28)}<em>{r.regulator}</em></button>
          {glyph(r, 40)}
          <button type="button" onClick={() => onSelectGene(r.target)} title={`Open ${r.target}`}>{geneGlyph(r.target, 28)}<em>{r.target}</em></button>
        </div>
        <p className="tp-sub"><b>{strength ? `${strength} prediction:` : "Prediction:"}</b> {r.directed
          ? <><em>{r.regulator}</em> {claim} <em>{r.target}</em>.{tie && " The direction is almost a tie."}{split && " The effect is unclear."}</>
          : <><em>{r.regulator}</em> and <em>{r.target}</em> {strength === "Strong" ? "are" : "may be"} linked{e.sign === 0 ? "" : ` by ${effect}`}. Which one regulates the other is unclear.</>}</p>
      </div>
      <section className="tp-section">
        <h4>Your data</h4>
        <div className="tp-stats">
          {stat(e.score.toFixed(2), "evidence", "How highly the methods rank this regulator for this target. 1 is the strongest.")}
          {stat(e.bootstrapVerified ? pct(e.confidence) : "—", e.bootstrapVerified ? "found again in repeat runs" : "no repeat runs", "Bootstrap confidence: share of repeat runs on resampled cells that find this edge again.")}
          {stat(`${e.count}/${methodCount}`, "methods agree", "Selected methods that report this edge.")}
        </div>
      </section>
      {literatureSection(e)}
      <section className="tp-section">
        <h4>Details</h4>
        <dl className="tp-detail">
          <dt>Direction</dt><dd title="Direction confidence: how far the evidence favors this direction over the reverse.">{!r.directed ? "Not resolved" : tie ? `Almost a tie (${pct(e.directionConfidence)} margin)` : <><em>{r.regulator}</em> → <em>{r.target}</em> ({pct(e.directionConfidence)} margin)</>}</dd>
          <dt>Effect</dt><dd title="Sign confidence: among repeat runs that gave an effect, the share that agree.">{e.sign === 0 ? "Not resolved" : e.signConfidence === null ? effect : `${split ? "Only " : ""}${pct(e.signConfidence)} of runs agree on ${effect}`}</dd>
          <dt>Methods</dt><dd>{e.supportingAlgorithms.length ? e.supportingAlgorithms.join(", ") : "—"}</dd>
        </dl>
      </section>
    </div>;
  };

  // ---- Gene card -------------------------------------------------------
  const geneCard = (id: string) => {
    const mine = byEvidence.filter(r => r.edge.source === id || r.edge.target === id);
    const regulates = mine.filter(r => r.directed && r.regulator === id);
    const regulatedBy = mine.filter(r => r.directed && r.target === id);
    const unknown = mine.filter(r => !r.directed);
    const act = mine.filter(r => r.edge.sign === 1).length, rep = mine.filter(r => r.edge.sign === -1).length;
    const tf = !!tfOf.get(id);
    const other = (r: Row) => r.regulator === id ? r.target : r.regulator;
    // Without any direction, every linked gene may be a target.
    const outgoing = anyDirected ? regulates : mine;
    const targets = [...new Set(outgoing.map(other))];
    const list = (title: string, items: Row[], partner: (r: Row) => string, empty: string) => <section className="tp-section">
      <h4>{title} · {items.length}</h4>
      {items.length ? <table><tbody>{items.map(r => <tr key={r.edge.key} {...rowEvents(r)} onClick={() => { setOpenedFrom({ edge: r.edge.key, gene: id }); onSelectEdge(r.edge.key); }} className={r.edge.key === selectedEdgeKey ? "is-sel" : undefined}>
        <td className="tp-gl">{glyph(r)}</td><td>{gene(partner(r))}</td><td className="n">{evidence(r.edge.score, 84)}</td><td className="n">{methodSupport(r.edge.count)}</td>
      </tr>)}</tbody></table> : <p className="tp-empty">{empty}</p>}
    </section>;
    return <div className="tp-card">
      <div className="tp-gene-head">{geneGlyph(id, 56)}<div><h3><i>{id}</i></h3><span className={`tp-tag${tf ? " is-tf" : ""}`}>{tf ? "Transcription factor" : "Other gene"}</span></div></div>
      <div className="tp-stats">
        {anyDirected ? <>{stat(regulates.length, "regulates")}{stat(regulatedBy.length, "regulated by")}</> : stat(mine.length, plural(mine.length, "edge").replace(/^\d+ /, ""))}
        {stat(mine.length ? mine[0].edge.score.toFixed(2) : "—", "strongest evidence")}
      </div>
      {(act > 0 || rep > 0) && <div className="tp-split">
        <div><span>{signGlyph(1, true, 16)} activation {act}</span><span>repression {rep} {signGlyph(-1, true, 16)}</span></div>
        <div className="tp-splitbar"><i style={{ flex: act }} /><i style={{ flex: rep }} /></div>
      </div>}
      {projectId && scope && <ExpressionSection key={`expression:${id}`} projectId={projectId} scope={scope} gene={id} color={tf ? T.tf : T.node} />}
      {projectId && targets.length >= 5 && <PathwaysSection key={id} projectId={projectId} regulator={id} targets={targets}
        onHover={genes => { const wanted = new Set(genes); onHighlightEdges?.(genes && outgoing.filter(r => wanted.has(other(r))).map(r => r.edge.key)); }} />}
      {anyDirected && list("Regulates", regulates, r => r.target, `${id} regulates no displayed gene.`)}
      {anyDirected && list("Regulated by", regulatedBy, r => r.regulator, "No regulator among the displayed edges.")}
      {unknown.length > 0 && list(anyDirected ? "Direction unknown" : "Edges", unknown, other, "")}
      <div className="tp-card-actions">
        <button type="button" className="tp-link" onClick={() => download("links", mine, id)}>⤓ CSV</button>
      </div>
    </div>;
  };

  // ---- Overview --------------------------------------------------------
  const overview = () => {
    const top = [...genes].sort((a, b) => (anyDirected ? b.targets - a.targets : b.total - a.total) || a.id.localeCompare(b.id)).slice(0, 6).filter(g => (anyDirected ? g.targets : g.total) > 0);
    const topMax = Math.max(1, ...top.map(g => anyDirected ? g.targets : g.total));
    // No headline numbers here: the tabs already count links and genes, and
    // the filter chips count links by sign.
    return <div className="tp-card">
      {communities}
      {edges.length > 0 && <EdgeDistributions edges={edges} onSelectEdge={onSelectEdge} onHoverEdge={onHoverEdge} onHighlightEdges={onHighlightEdges} onExportFigure={onExportFigure} />}
      {top.length > 0 && <section className="tp-section">
        <div className="tp-section-head"><h4>Top {top.length} {anyDirected ? "regulators" : "hubs"}</h4><button type="button" className="tp-more-link" onClick={() => setView("genes")}>All genes →</button></div>
        <table><tbody>{top.map(g => {
          const v = anyDirected ? g.targets : g.total;
          return <tr key={g.id} onClick={() => onSelectGene(g.id)} title={`Open ${g.id}`}>
            <td className="tp-node-glyph">{geneGlyph(g.id, 16)}</td><td><span className="tp-gene is-strong"><em>{g.id}</em></span></td>
            <td className="n"><span className="tp-ev"><span className="tp-track" style={{ width: 110 }}><span className="tp-fill is-tf" style={{ width: Math.round((v / topMax) * 110), background: T.tf }} /></span><span className="tp-num">{v}</span></span></td>
          </tr>;
        })}</tbody></table>
      </section>}
      {byEvidence.length > 0 && <section className="tp-section">
        <div className="tp-section-head"><h4>Top {Math.min(5, byEvidence.length)} edges</h4><button type="button" className="tp-more-link" onClick={() => setView("links")}>All edges →</button></div>
        <table><tbody>{byEvidence.slice(0, 5).map(r => <tr key={r.edge.key} {...rowEvents(r)}>
          <td>{gene(r.regulator)}</td><td className="tp-gl">{glyph(r)}</td><td>{gene(r.target)}</td><td className="n">{evidence(r.edge.score, 44)}</td>
        </tr>)}</tbody></table>
      </section>}
      {structure}
    </div>;
  };

  // ---- Tables ----------------------------------------------------------
  const total = view === "genes" ? matchingGenes.length : matchingRows.length;
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + 2 * OVERSCAN;
  const start = Math.max(0, Math.min(total - visibleCount, firstRow - OVERSCAN));
  const end = Math.min(total, start + visibleCount);
  const linkColumns = literatureByKey ? 7 : 6;
  const linksTable = () => <>
    <table className="tp-table" aria-rowcount={total + 1}>
      <thead><tr>
        <th onClick={() => sortLink("regulator")}>{anyDirected ? "Regulator" : "Gene"}{arrow(linkSort.key === "regulator", linkSort.desc)}</th>
        <th aria-label="Effect" />
        <th onClick={() => sortLink("target")}>{anyDirected ? "Target" : "Gene"}{arrow(linkSort.key === "target", linkSort.desc)}</th>
        {literatureByKey && <th onClick={() => sortLink("literature")} title="Is this edge reported in the literature?">Literature{arrow(linkSort.key === "literature", linkSort.desc)}</th>}
        <th className="n" onClick={() => sortLink("evidence")}>Evidence{arrow(linkSort.key === "evidence", linkSort.desc)}</th>
        <th className="n" onClick={() => sortLink("confidence")} title="Bootstrap confidence">Conf{arrow(linkSort.key === "confidence", linkSort.desc)}</th>
        <th className="n" onClick={() => sortLink("methods")}>Methods{arrow(linkSort.key === "methods", linkSort.desc)}</th>
      </tr></thead>
      <tbody>{tableSpacer(start, linkColumns, rowHeight)}{matchingRows.slice(start, end).map((r, i) => <tr aria-rowindex={start + i + 2} key={r.edge.key} {...rowEvents(r)} className={r.edge.key === selectedEdgeKey ? "is-sel" : undefined}>
        <td>{gene(r.regulator)}</td><td className="tp-gl">{glyph(r)}</td><td>{gene(r.target)}</td>
        {literatureByKey && <td>{reported(r.edge.key)}</td>}
        <td className="n">{literatureByKey ? <span className="tp-num">{r.edge.score.toFixed(3)}</span> : evidence(r.edge.score)}</td><td className="n">{confidence(r.edge)}</td><td className="n">{methodSupport(r.edge.count)}</td>
      </tr>)}{tableSpacer(total - end, linkColumns, rowHeight)}</tbody>
    </table>
  </>;
  const geneColumns = 2 + (anyDirected ? 2 + Number(anyUnknown) : 0);
  const genesTable = () => <table className="tp-table" aria-rowcount={total + 1}>
    <thead><tr>
      <th onClick={() => sortGene("gene")}>Gene{arrow(geneSort.key === "gene", geneSort.desc)}</th>
      {anyDirected && <th className="n" onClick={() => sortGene("targets")} title="Genes it regulates">Targets{arrow(geneSort.key === "targets", geneSort.desc)}</th>}
      {anyDirected && <th className="n" onClick={() => sortGene("regulators")} title="Genes that regulate it">Regulators{arrow(geneSort.key === "regulators", geneSort.desc)}</th>}
      {anyDirected && anyUnknown && <th className="n" onClick={() => sortGene("unknown")} title="Edges with no resolved direction">Unknown{arrow(geneSort.key === "unknown", geneSort.desc)}</th>}
      <th className="n" onClick={() => sortGene("total")}>Edges{arrow(geneSort.key === "total", geneSort.desc)}</th>
    </tr></thead>
    <tbody>{tableSpacer(start, geneColumns, rowHeight)}{matchingGenes.slice(start, end).map((g, i) => <tr aria-rowindex={start + i + 2} key={g.id} className={g.id === selectedGene ? "is-sel" : undefined} onClick={() => onSelectGene(g.id === selectedGene ? null : g.id)}>
      <td><span className="tp-gene">{geneGlyph(g.id, 12)}<em>{g.id}</em></span></td>
      {anyDirected && <td className="n tp-num">{g.targets}</td>}
      {anyDirected && <td className="n tp-num">{g.regulators}</td>}
      {anyDirected && anyUnknown && <td className="n tp-num">{g.unknown}</td>}
      <td className="n tp-num">{g.total}</td>
    </tr>)}{tableSpacer(total - end, geneColumns, rowHeight)}</tbody>
  </table>;

  const card = selectedEdge ? linkCard(selectedEdge) : selectedGene && tfOf.has(selectedGene) ? geneCard(selectedGene) : null;
  // A detail replaces the tabs: one clear way back instead of three unselected tabs.
  const backGene = selectedEdge && openedFrom?.edge === selectedEdge.key && tfOf.has(openedFrom.gene) ? openedFrom.gene : null;
  const goBack = () => { if (backGene) onSelectGene(backGene); else if (selectedEdge) onSelectEdge(null); else onSelectGene(null); };
  const tab = (key: View, label: string, count?: number) => <button type="button" role="tab" aria-selected={view === key}
    onClick={() => { setFirstRow(0); setView(key); if (selectedEdgeKey) onSelectEdge(null); else if (selectedGene) onSelectGene(null); if (key === "overview") onOverview?.(); }}>
    {label}{count !== undefined && <span className="tp-count">{count.toLocaleString()}</span>}
  </button>;

  return <aside className="tp" aria-label="Network details">
    <div className="tp-head">
      {card ? <button type="button" className="tp-back" onClick={goBack}><span aria-hidden="true">←</span> {backGene ? <>Back to <em>{backGene}</em></> : `Back to ${{ overview: "overview", links: "all edges", genes: "all genes" }[view]}`}</button>
      : <div className="tp-tabs" role="tablist">
        {tab("overview", "Overview")}
        {tab("links", "Edges", edges.length)}
        {tab("genes", "Genes", nodes.length)}
      </div>}
      <button type="button" className="tp-hide" onClick={onHide} aria-label="Hide panel" title="Hide panel">⟩</button>
    </div>
    {filter && <div className="tp-filter">{filter}</div>}
    {contextHeader}
    {!card && view !== "overview" && <input type="search" aria-label="Filter by gene name" placeholder="Filter by gene name" value={search}
      className="mx-3 mb-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm"
      onChange={event => { setFirstRow(0); setSearch(event.target.value); }} />}
    {!card && literatureBar?.(view === "links")}
    <div className="tp-body" ref={bodyRef} onScroll={event => {
      if (!card && view !== "overview") setFirstRow(Math.floor(event.currentTarget.scrollTop / rowHeight));
    }} onMouseLeave={() => onHoverEdge(null)}>
      {card ?? (view === "overview" ? overviewContent ?? overview() : view === "links" ? linksTable() : genesTable())}
    </div>
    {!card && view !== "overview" && <div className="tp-foot">
      <span>{view === "links" ? `${plural(matchingRows.length, "edge")}${edgeHoverHint ? " · hover a row to see it on the network" : ""}` : plural(matchingGenes.length, "gene")}</span>
      <button type="button" className="tp-link" onClick={() => download(view)}>⤓ CSV</button>
    </div>}
  </aside>;
}

export default memo(NetworkTablePanel);
