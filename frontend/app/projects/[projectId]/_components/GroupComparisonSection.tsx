"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { GROUP_COLORS } from "../../_lib/groupColors";
import {
  agreedEdges, defaultAgreement, donorsAgreeing, edgeTable, formatP, geneTable, groupPathways, headlineRegulators, noiseShare, pathwayTable, regulatorTable,
  type GroupEdge, type GroupGene, type GroupPathway, type GroupRegulator, type GroupReport, type GroupSide, type ReportEdges,
} from "../_lib/groupComparison";
import { PATHWAY_SOURCE_NAMES, pathwayUnavailable, pathwayUrl } from "../_lib/pathways";
import DifferentialScatter from "./DifferentialScatter";
import DownloadMenu from "./DownloadMenu";
import { FIG_FONT, FIG_GRID, FIG_INK, FIG_MUTED, FIG_RULE, field, link, note, short } from "./figureTheme";
import { InsightEmptyState, InsightPanel, useContainerWidth } from "./InsightPrimitives";
import { useFileDownloads } from "./OutputExportContext";

const FIRST_REGULATORS = 20;
const FIRST_TARGETS = 8;
const FIRST_PATHWAYS = 12;
const FIRST_EDGES = 80;
/** Standard deviations below which a regulator’s own level counts as unchanged. */
const SAME_EXPRESSION = 0.2;

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const UNCHANGED = "#8a949e";
const SECTIONS = { regulators: "differential-regulators", edges: "differential-edges", genes: "differential-genes", pathways: "differential-pathways" };

const correlationText = (value: number) => (Math.abs(value) < 0.005 ? "0.00" : value.toFixed(2).replace("-", "−"));
const jumpTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
const sideOf = (difference: number): GroupSide => (difference < 0 ? "a" : "b");

function Dot({ side }: { side: "a" | "b" }) {
  return <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: GROUP_COLORS[side] }} />;
}

function Group({ side, name }: { side: "a" | "b"; name: string }) {
  return <span className="inline-flex min-w-0 items-center gap-1.5"><Dot side={side} /><span className="truncate" title={name}>{name}</span></span>;
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">{children}</p>;
}

function onEnter(event: KeyboardEvent, action: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  action();
}

/* ------------------------------ regulators ------------------------------ */

function niceLimit(value: number) {
  const step = value <= 0.5 ? 0.1 : value <= 1.2 ? 0.25 : 0.5;
  return { limit: Math.max(step * 2, Math.ceil((value * 1.04) / step) * step), step: value <= 0.5 ? 0.1 : value <= 1.2 ? 0.5 : 1 };
}

/** The group where the regulator itself is more expressed, if there is one. */
const ownSide = (row: GroupRegulator) => (Math.abs(row.expression_difference) < SAME_EXPRESSION ? null : sideOf(row.expression_difference));

function RegulatorPlot({ rows, names, selected, onSelect, svgRef }: {
  rows: GroupRegulator[];
  names: { a: string; b: string };
  selected: string;
  onSelect: (regulator: string) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const [width, measure] = useContainerWidth();
  const w = Math.max(300, width || 640);
  // On a phone the group names get a line of their own above the plot.
  const narrow = w < 480;
  const [left, right, top, rowHeight] = narrow ? [84, 48, 60, 32] : [96, 124, 46, 28];
  const nameEnds = narrow ? [1, w - 1] : [left, w - right];
  const height = top + rows.length * rowHeight + 46;
  const { limit, step } = niceLimit(Math.max(...rows.flatMap(row => [row.difference, row.low ?? 0, row.high ?? 0].map(Math.abs))));
  const x = (value: number) => left + ((value + limit) / (2 * limit)) * (w - left - right);
  const ticks = Array.from({ length: 2 * Math.floor(limit / step + 1e-6) + 1 }, (_, i) => (i - Math.floor(limit / step + 1e-6)) * step);
  const bottom = top + rows.length * rowHeight;
  const room = Math.floor((nameEnds[1] - nameEnds[0]) / 2 / 7.5) - 11;
  const labelled = ticks.filter(tick => tick === 0 || !narrow || Math.abs(tick) === Math.abs(ticks[0]));
  return (
    <div ref={measure}>
      <svg ref={svgRef} viewBox={`0 0 ${w} ${height}`} className="block w-full" role="group" aria-label="Regulators ordered by how much their activity differs" fontSize={12} fill={FIG_INK} style={{ fontFamily: FIG_FONT, fontVariantNumeric: "tabular-nums" }}>
        <circle cx={nameEnds[0] + 5} cy={14} r={5} fill={GROUP_COLORS.a} />
        <text x={nameEnds[0] + 15} y={18} fontWeight="bold">Higher in {short(names.a, Math.max(6, room))}</text>
        <circle cx={nameEnds[1] - 5} cy={14} r={5} fill={GROUP_COLORS.b} />
        <text x={nameEnds[1] - 15} y={18} textAnchor="end" fontWeight="bold">Higher in {short(names.b, Math.max(6, room))}</text>
        <text x={w - 6} y={narrow ? 40 : 18} textAnchor="end" fontWeight="bold">Own expression</text>
        {ticks.map(tick => (
          <g key={tick}>
            <path d={`M${x(tick)} ${top - 10}V${bottom}`} stroke={tick === 0 ? FIG_MUTED : FIG_GRID} />
            {labelled.includes(tick) ? <text x={x(tick)} y={bottom + 16} textAnchor="middle" fontSize={11} fill={FIG_MUTED}>{Number(tick.toFixed(2))}</text> : null}
          </g>
        ))}
        <text x={narrow ? w / 2 : (left + w - right) / 2} y={bottom + 36} textAnchor="middle" fill={FIG_MUTED}>Difference in activity (standard deviations)</text>
        {rows.map((row, index) => {
          const y = top + index * rowHeight + rowHeight / 2 - 5;
          const color = row.changed === false ? UNCHANGED : GROUP_COLORS[sideOf(row.difference)];
          const active = row.regulator === selected;
          const own = ownSide(row);
          const [mx, tip] = [w - (narrow ? 24 : 50), own === "a" ? -1 : 1];
          return (
            <g
              key={row.regulator}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              aria-label={`${row.regulator}, higher in ${names[sideOf(row.difference)]}, difference ${Math.abs(row.difference).toFixed(2)}. Own expression ${own ? `higher in ${names[own]}` : "about the same"}`}
              onClick={() => onSelect(row.regulator)}
              onKeyDown={event => onEnter(event, () => onSelect(row.regulator))}
              className="group cursor-pointer outline-none"
            >
              <title>{`${row.regulator}: ${row.difference > 0 ? "+" : "−"}${Math.abs(row.difference).toFixed(2)}${row.low === undefined ? "" : ` (95% interval ${row.low.toFixed(2)} to ${row.high?.toFixed(2)})`}`}</title>
              {/* Multiplied, so the axis lines stay visible through the highlight. */}
              <rect data-ui x={1} y={y - rowHeight / 2} width={w - 2} height={rowHeight} rx={7} style={{ mixBlendMode: "multiply" }} className={active ? "fill-brand-soft" : "fill-transparent group-hover:fill-slate-50 group-focus-visible:fill-slate-100"} />
              <text x={left - 12} y={y + 4} textAnchor="end" fontWeight={active ? "bold" : "normal"} data-export-weight="normal">{short(row.regulator, 11)}</text>
              {row.low !== undefined && row.high !== undefined ? <path d={`M${x(row.low)} ${y}H${x(row.high)}`} stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
              <circle cx={x(row.difference)} cy={y} r={5.5} fill={color} stroke="white" strokeWidth={1.5} />
              {own
                ? <path d={`M${mx - 4 * tip} ${y - 5.5}L${mx + 5.5 * tip} ${y}L${mx - 4 * tip} ${y + 5.5}Z`} fill={GROUP_COLORS[own]} />
                : <path d={`M${mx - 5} ${y}h10`} stroke={UNCHANGED} strokeWidth={2} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function DonorPlot({ row, name, measure, report, svgRef }: { row: Pick<GroupRegulator, "donors_a" | "donors_b">; name: string; measure: "Activity" | "Expression"; report: GroupReport; svgRef: React.RefObject<SVGSVGElement | null> }) {
  const { group_a: a, group_b: b, design } = report.comparison;
  const paired = design?.kind === "paired";
  const [w, h, top, bottom] = [320, 196, 14, 158];
  const all = [...row.donors_a, ...row.donors_b];
  const low = Math.min(...all);
  const span = Math.max(...all) - low || 1;
  const y = (value: number) => bottom - 8 - ((value - low) / span) * (bottom - top - 16);
  const at = { a: 104, b: 250 };
  // Unpaired donors are spread sideways so equal values stay visible.
  const nudge = (index: number, count: number) => (paired ? 0 : (index - (count - 1) / 2) * Math.min(9, 60 / count));
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  return (
    <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${measure} of ${name} per donor in ${a} and ${b}`} className="mx-auto block w-full max-w-[24rem]" fontSize={12} fill={FIG_INK} style={{ fontFamily: FIG_FONT }}>
      <path d={`M44 ${top}V${bottom}H${w - 8}`} stroke={FIG_RULE} fill="none" />
      <text transform={`translate(24 ${(top + bottom) / 2}) rotate(-90)`} textAnchor="middle" fill={FIG_MUTED}>{measure}</text>
      {paired ? row.donors_a.map((value, i) => (
        <path key={i} d={`M${at.a} ${y(value)}L${at.b} ${y(row.donors_b[i])}`} stroke="#aab4be" strokeWidth={1.5}>
          <title>{`Donor ${design?.donors_a[i]}`}</title>
        </path>
      )) : (["a", "b"] as const).map(side => (
        <path key={side} d={`M${at[side] - 34} ${y(mean(row[`donors_${side}`]))}h68`} stroke={FIG_INK} strokeWidth={2} />
      ))}
      {(["a", "b"] as const).map(side => row[`donors_${side}`].map((value, i, values) => (
        <circle key={side + i} cx={at[side] + nudge(i, values.length)} cy={y(value)} r={5} fill={GROUP_COLORS[side]} stroke="white" strokeWidth={1.5}>
          <title>{`Donor ${design?.[`donors_${side}`][i]}: ${value.toFixed(2)}`}</title>
        </circle>
      )))}
      <text x={at.a} y={bottom + 20} textAnchor="middle" fontWeight="bold">{short(a, 20)}</text>
      <text x={at.b} y={bottom + 20} textAnchor="middle" fontWeight="bold">{short(b, 20)}</text>
    </svg>
  );
}

function RegulatorDetail({ row, report, onShowNetwork }: { row: GroupRegulator; report: GroupReport; onShowNetwork?: (gene: string, side: GroupSide) => void }) {
  const [allTargets, setAllTargets] = useState(false);
  const donorRef = useRef<SVGSVGElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  const { group_a: a, group_b: b, design } = report.comparison;
  const names = { a, b };
  const side = sideOf(row.difference);
  const paired = design?.kind === "paired";
  const own = ownSide(row);
  const targets = allTargets ? row.targets : row.targets.slice(0, FIRST_TARGETS);
  const file = `differential-${row.regulator}`;
  const ownText = !own ? "Its own expression is about the same in both groups."
    : own === side ? "Its own expression is higher there too."
    : "Its own expression points the other way, so read this one with care.";
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-lg font-extrabold text-slate-950 wrap-anywhere">{row.regulator}</h4>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-700">
            {row.changed === false ? "No clear change" : <><Dot side={side} /><span className="truncate">More active in {names[side]}</span></>}
          </p>
        </div>
        <DownloadMenu ariaLabel={`Download ${row.regulator} details`} items={[
          ...(row.donors_a.length ? [
            { label: "Figure", format: "SVG", onSelect: () => downloadSvg(donorRef.current!, `${file}-donors.svg`) },
            { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(donorRef.current!, `${file}-donors.png`, 4) },
          ] : []),
          { label: "Targets", format: "CSV", onSelect: () => downloadCsv(`${file}-targets.csv`, [
            ["regulator", "target", "changes_with_regulator", `expression_difference (${b} minus ${a})`, "found_in_network_of"],
            ...row.targets.map(t => [row.regulator, t.gene, t.effect === "up" ? "rises" : "falls", t.difference, [...t.groups].map(g => names[g as "a" | "b"]).join("; ")]),
          ]) },
        ]} />
      </div>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        {ownText}
        {row.donors_a.length && paired ? ` ${donorsAgreeing(row)} of ${row.donors_a.length} donors show this difference.` : ""}
        {row.q_value !== undefined ? ` Adjusted p = ${formatP(row.q_value)}.` : ""}
      </p>
      {row.donors_a.length ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-2">
          <DonorPlot row={row} name={row.regulator} measure="Activity" report={report} svgRef={donorRef} />
          <p className="pb-1 text-center text-xs text-slate-500">{paired ? "Each line is one donor" : "Each dot is one donor; the bar is the average"}</p>
        </div>
      ) : null}
      <div className="mt-4 flex items-baseline justify-between gap-3">
        <h5 className="text-sm font-bold text-slate-900">{plural(row.targets.length, "likely target")}</h5>
        {onShowNetwork ? <button type="button" className={`${link} text-xs max-sm:min-h-11`} onClick={() => onShowNetwork(row.regulator, sideOf(row.difference))}>Show in the {short(row.difference < 0 ? report.comparison.group_a : report.comparison.group_b, 18)} network</button> : null}
      </div>
      <table className="mt-1 w-full text-left text-sm">
        <thead className="text-xs text-slate-500">
          <tr><th className="py-1.5 pr-2 font-medium">Gene</th><th className="py-1.5 pr-2 font-medium">Expression higher in</th><th className="py-1.5 text-right font-medium">With {short(row.regulator, 9)}, it</th></tr>
        </thead>
        <tbody>
          {targets.map(target => (
            <tr key={target.gene} className="border-t border-slate-200/80">
              <td className="py-1.5 pr-2 font-semibold text-slate-900 wrap-anywhere">{target.gene}</td>
              <td className="max-w-32 py-1.5 pr-2 text-slate-700">{Math.abs(target.difference) < 0.05 ? "Neither" : <Group side={sideOf(target.difference)} name={names[sideOf(target.difference)]} />}</td>
              <td className="py-1.5 text-right text-slate-700">{target.effect === "up" ? "rises ↑" : "falls ↓"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {row.targets.length > FIRST_TARGETS ? (
        <button type="button" className={`${link} mt-2 text-xs max-sm:min-h-11`} aria-expanded={allTargets} onClick={() => setAllTargets(!allTargets)}>
          {allTargets ? "Show fewer" : `Show all ${row.targets.length}`}
        </button>
      ) : null}
    </div>
  );
}

function RegulatorsPanel({ report, picked, setPicked, onShowNetwork }: { report: GroupReport; picked: string | null; setPicked: (regulator: string) => void; onShowNetwork?: (gene: string, side: GroupSide) => void }) {
  const regulators = report.regulators!;
  const { group_a: a, group_b: b, design } = report.comparison;
  const changed = regulators.rows.filter(row => row.changed).length;
  const [all, setAll] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const figure = useRef<SVGSVGElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  // With nothing significant, an empty chart would hide what was tested.
  const showAll = all || !changed;
  const listed = headlineRegulators(regulators.rows, regulators.tested, showAll);
  const strongest = new Set([...listed].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference)).slice(0, FIRST_REGULATORS).map(r => r.regulator));
  const rows = expanded ? listed : listed.filter(row => strongest.has(row.regulator));
  const top = [...rows].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference))[0];
  const row = regulators.rows.find(item => item.regulator === picked) ?? top;
  return (
    <InsightPanel
      title="Regulators that change"
      description={regulators.tested
        ? `Which regulators act differently in ${a} and ${b}? Select one to see its donors and targets.`
        : `Regulators with the largest differences between ${a} and ${b}. Select one to see its targets.`}
      aside={rows.length ? (
        <DownloadMenu ariaLabel="Download regulators that change" items={[
          { label: "Figure", format: "SVG", onSelect: () => downloadSvg(figure.current!, "differential-regulators.svg") },
          { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(figure.current!, "differential-regulators.png", 4) },
          { label: "All regulators", format: "CSV", onSelect: () => downloadCsv("differential-regulators.csv", regulatorTable(report)) },
        ]} />
      ) : undefined}
    >
      {!regulators.rows.length || !row ? (
        <InsightEmptyState title="No regulator could be compared" detail={`A regulator needs at least ${regulators.minimum_targets} likely targets in these networks. More genes, or more methods, usually help.`} />
      ) : (
        <>
          {!regulators.tested ? (
            <div className="mb-5"><Notice>
              These differences are not tested. {design?.kind === "none" ? "Without a donor column" : "With fewer than 3 donors in each group"}, a difference between people cannot be told apart from a difference between groups.
            </Notice></div>
          ) : (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">
                {changed ? <><strong className="text-slate-950">{changed} of {regulators.rows.length}</strong> regulators changed.</> : <>None of the {regulators.rows.length} regulators changed clearly. Gray means no clear change.</>}
              </p>
              {changed && changed < regulators.rows.length ? (
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700 max-sm:min-h-11">
                  <input type="checkbox" className="size-4 accent-brand" checked={all} onChange={event => setAll(event.target.checked)} />
                  Include unchanged
                </label>
              ) : null}
            </div>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <RegulatorPlot rows={rows} names={{ a, b }} selected={row.regulator} onSelect={setPicked} svgRef={figure} />
              {listed.length > FIRST_REGULATORS ? (
                <button type="button" className={`${link} mt-2 text-sm max-sm:min-h-11`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  {expanded ? `Show the top ${FIRST_REGULATORS}` : `Show all ${listed.length}`}
                </button>
              ) : null}
            </div>
            <RegulatorDetail key={row.regulator} row={row} report={report} onShowNetwork={onShowNetwork} />
          </div>
          <p className={`mt-5 border-t border-slate-200 pt-3 ${note}`}>
            Activity is the average expression of a regulator’s likely targets, not of the regulator itself.
            {regulators.tested ? " Lines show 95% intervals across donors." : ""} Under Own expression, a triangle points to the group where the regulator itself is more expressed, and a dash means about the same. Regulators that share targets often change together, so start with those whose own expression changes too. SD is one standard deviation across all cells.
            {regulators.too_few_targets ? ` ${plural(regulators.too_few_targets, "regulator")} had fewer than ${regulators.minimum_targets} targets and could not be compared.` : ""}
            {report.tf_list_used === false ? " No list of known regulators matched your genes, so every gene was treated as a possible regulator." : ""}
          </p>
        </>
      )}
    </InsightPanel>
  );
}

/* --------------------------------- edges -------------------------------- */

const edgeKey = (edge: GroupEdge) => `${edge.source}\u0000${edge.target}`;
function EdgeReliability({ edges, found, minimum, all }: { edges: ReportEdges; found: number; minimum: number; all: boolean }) {
  if (!found) return null;
  const share = noiseShare(edges, minimum, all);
  if (share === null) return <p className="min-w-0 flex-1 basis-72 text-sm leading-6 text-slate-600">How many of these changes are noise could not be estimated here.</p>;
  return (
    <div className="min-w-0 flex-1 basis-56">
      <p className="text-sm text-slate-700"><strong className="text-slate-950">{plural(found, "edge")}</strong> {found === 1 ? "changes" : "change"}. About <strong className="text-slate-950">{Math.round(found * share)}</strong> may be noise.</p>
      <p className={`mt-1 text-sm font-semibold ${share < 0.2 ? "text-emerald-800" : share < 0.5 ? "text-amber-800" : "text-rose-700"}`}>
        {share < 0.2 ? "Most of these changes are likely real." : share < 0.5 ? "Many are likely real, but not all." : "Treat single edges as weak leads."}
      </p>
    </div>
  );
}

function EdgeDetail({ edge, edges, names, methodName }: { edge: GroupEdge; edges: ReportEdges; names: { a: string; b: string }; methodName: (id: string) => string }) {
  const place = (rank: number | null) => rank === null ? `below ${edges.weak_rank}` : Number(rank.toFixed(1)).toString();
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5" aria-live="polite">
      <h4 className="text-lg font-extrabold text-slate-950 wrap-anywhere">{edge.source} <span className="text-slate-400">{edge.directed ? "→" : "–"}</span> {edge.target}</h4>
      <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-700"><Dot side={edge.side} /><span className="truncate">Stronger in {names[edge.side]}</span></p>
      <h5 className="mt-4 text-sm font-bold text-slate-900">Rank in each method</h5>
      <table className="mt-1 w-full text-left text-sm tabular-nums">
        <thead className="text-xs text-slate-500"><tr><th className="py-1.5 pr-2 font-medium">Method</th>{(["a", "b"] as const).map(side => <th key={side} className="max-w-28 py-1.5 pl-2 font-medium"><Group side={side} name={names[side]} /></th>)}</tr></thead>
        <tbody>
          {edges.methods.map(method => (
            <tr key={method} className={`border-t border-slate-200/80 ${edge.methods.includes(method) ? "font-semibold text-slate-900" : "text-slate-500"}`}>
              <td className="py-1.5 pr-2">{methodName(method)}</td>
              {(edge.ranks[method] ?? [null, null]).map((rank, i) => <td key={i} className="py-1.5 pl-2">{place(rank)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs leading-5 text-slate-600">1 is the strongest among all possible regulators of the gene. An edge changes when it ranks {edges.strong_rank} or better in one group and below {edges.weak_rank} in the other. Methods that found this are in bold.</p>
    </div>
  );
}

function EdgesPanel({ report, methodName }: { report: GroupReport; methodName: (id: string) => string }) {
  const edges = report.edges!;
  const { group_a: a, group_b: b } = report.comparison;
  const names = { a, b };
  const [choice, setChoice] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { downloadCsv } = useFileDownloads();
  const [everyGene, setEveryGene] = useState(false);
  const minimum = Math.min(choice ?? defaultAgreement(edges, everyGene), edges.methods.length);
  const found = useMemo(() => agreedEdges(edges, minimum, everyGene), [edges, minimum, everyGene]);
  const someWithout = edges.changed.some(edge => !edge.regulator);
  const shared = edges.shared[everyGene ? "all" : "regulator"][minimum - 1];
  const rows = showAll ? found : found.slice(0, FIRST_EDGES);
  const edge = found.find(item => edgeKey(item) === selected) ?? found[0];
  return (
    <InsightPanel
      title="Edges that change"
      description={`${someWithout && !everyGene ? "Edges of known regulators that are" : "Edges that are"} strong in one group and far weaker in the other. Select one to see each method.`}
      aside={found.length ? (
        <DownloadMenu ariaLabel="Download edges that change" items={[
          { label: `Edges shown (${found.length})`, format: "CSV", onSelect: () => downloadCsv("differential-edges.csv", edgeTable(report, found, methodName)) },
        ]} />
      ) : undefined}
    >
      <div className="mb-5 flex flex-wrap items-start gap-x-10 gap-y-5 rounded-2xl bg-slate-50 p-4">
        <div>
        {edges.methods.length > 1 ? (
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700">Show edges agreed by</span>
            <select className={`${field} max-sm:h-11`} value={minimum} onChange={event => { setChoice(Number(event.target.value)); setSelected(null); }}>
              {edges.methods.map((_, i) => (
                <option key={i} value={i + 1}>{i + 1 === edges.methods.length ? (i === 1 ? "both methods" : `all ${i + 1} methods`) : `${i + 1} or more ${i ? "methods" : "method"}`} ({agreedEdges(edges, i + 1, everyGene).length})</option>
              ))}
            </select>
          </label>
        ) : null}
        {someWithout ? (
          <label className={`${edges.methods.length > 1 ? "mt-2.5" : ""} flex cursor-pointer items-center gap-2 text-sm text-slate-700 max-sm:min-h-11`}>
            <input type="checkbox" className="size-4 accent-brand" checked={everyGene} onChange={event => { setEveryGene(event.target.checked); setSelected(null); }} />
            Include edges without a regulator
          </label>
        ) : null}
        </div>
        <EdgeReliability edges={edges} found={found.length} minimum={minimum} all={everyGene} />
      </div>
      {!found.length ? (
        <InsightEmptyState title="No edges changed at this setting" detail={edges.methods.length > 1 && minimum > 1 ? "Try fewer agreeing methods." : "The networks of the two groups share their strongest edges."} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="relative max-h-[34rem] min-w-0 overflow-y-auto rounded-2xl border border-slate-200" tabIndex={0} role="region" aria-label="Edges that change">
            <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_3.5rem] sm:grid-cols-[minmax(0,1fr)_7rem_7rem_5rem] gap-2 border-b border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-500">
              <span className="self-end">Edge</span>
              <span className="col-span-2 text-center">Correlation in</span>
              <span className="self-end text-right">Methods</span>
              <span />{(["a", "b"] as const).map(side => <span key={side} className="flex min-w-0 justify-end"><Group side={side} name={names[side]} /></span>)}<span />
            </div>
            <ul>
              {rows.map(item => {
                const key = edgeKey(item);
                const active = item === edge;
                return (
                  <li key={key} className="border-b border-slate-100 last:border-0">
                    <button type="button" aria-pressed={active} onClick={() => setSelected(key)} className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_3.5rem] sm:grid-cols-[minmax(0,1fr)_7rem_7rem_5rem] items-center gap-2 px-3 py-2 text-left text-sm max-sm:min-h-11 ${active ? "bg-brand-soft" : "hover:bg-slate-50"} focus-visible:-outline-offset-2`}>
                      <span className="font-semibold text-slate-900 wrap-anywhere max-sm:col-span-full"><span className="sr-only">Stronger in {names[item.side]}: </span>{item.source} <span className="text-slate-400">{item.directed ? "→" : "–"}</span> {item.target}</span>
                      <span className="sm:hidden" />
                      {(["a", "b"] as const).map((side, i) => (
                        <span key={side} className={`flex items-center justify-end gap-1.5 tabular-nums ${side === item.side ? "font-bold text-slate-950" : "text-slate-500"}`}>
                          {side === item.side ? <Dot side={side} /> : null}{correlationText(item.correlation[i])}
                        </span>
                      ))}
                      <span className="text-right tabular-nums text-slate-700">{item.methods.length} of {edges.methods.length}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {found.length > rows.length ? <button type="button" className={`${link} w-full py-3 text-sm`} onClick={() => setShowAll(true)}>Show all {found.length}</button> : null}
          </div>
          <EdgeDetail edge={edge} edges={edges} names={names} methodName={methodName} />
        </div>
      )}
      <p className={`mt-5 border-t border-slate-200 pt-3 ${note}`}>
        Correlation runs from −1 to 1; 0 means no link. The dot marks the group with the stronger edge. {shared ? `${plural(shared, "edge")} ${shared === 1 ? "is" : "are"} strong in both groups. ` : ""}Noise is what also changes between two halves of the same group. Use changed edges as leads to test, not as proof.
        {report.comparison.edges?.genes_left_out.length ? ` ${plural(report.comparison.edges.genes_left_out.length, "gene")} expressed in too few cells of one group ${report.comparison.edges.genes_left_out.length === 1 ? "was" : "were"} left out: ${report.comparison.edges.genes_left_out.slice(0, 8).join(", ")}${report.comparison.edges.genes_left_out.length > 8 ? "…" : ""}.` : ""}
      </p>
    </InsightPanel>
  );
}

/* --------------------------------- genes -------------------------------- */

function GenesPanel({ report, picked, setPicked, onPickRegulator }: { report: GroupReport; picked: string | null; setPicked: (gene: string) => void; onPickRegulator: (regulator: string) => void }) {
  const genes = report.genes!;
  const { group_a: a, group_b: b, design } = report.comparison;
  const names = { a, b };
  const figure = useRef<SVGSVGElement>(null);
  const donors = useRef<SVGSVGElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  const gene: GroupGene | undefined = genes.rows.find(row => row.gene === picked) ?? genes.rows[0];
  if (!gene) return null;
  const changed = genes.rows.filter(row => row.changed);
  const higher = changed.filter(row => row.difference > 0).length;
  const paired = design?.kind === "paired";
  const side = sideOf(gene.difference);
  const regulators = (report.regulators?.rows ?? []).filter(row => row.targets.some(target => target.gene === gene.gene));
  return (
    <InsightPanel
      title="Genes that change"
      description={`Average expression of each analyzed gene in ${a} and ${b}. The further from the dashed line, the bigger the change. Select a gene for details.`}
      aside={<DownloadMenu ariaLabel="Download genes that change" items={[
        { label: "Figure", format: "SVG", onSelect: () => downloadSvg(figure.current!, "differential-genes.svg") },
        { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(figure.current!, "differential-genes.png", 4) },
        { label: "All genes", format: "CSV", onSelect: () => downloadCsv("differential-genes.csv", geneTable(report)) },
      ]} />}
    >
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {genes.tested ? <p className="mb-3 text-sm text-slate-700"><strong className="text-slate-950">{changed.length} of {genes.rows.length}</strong> genes changed: {higher} higher in {b}, {changed.length - higher} higher in {a}.</p> : null}
          <DifferentialScatter
            points={genes.rows.map(row => ({
              id: row.gene, x: row.mean_a, y: row.mean_b, diamond: row.regulator,
              color: row.changed === false ? UNCHANGED : GROUP_COLORS[sideOf(row.difference)],
              description: `${row.gene}: ${row.mean_a.toFixed(2)} in ${a}, ${row.mean_b.toFixed(2)} in ${b}`,
            }))}
            corners={{ top: `Higher in ${short(b, 18)}`, bottom: `Higher in ${short(a, 18)}` }}
            xLabel={`Expression in ${short(a, 24)}`}
            yLabel={`Expression in ${short(b, 24)}`}
            label={`Expression of each gene in ${a} and ${b}`}
            selected={gene.gene}
            onSelect={setPicked}
            svgRef={figure}
          />
        </div>
        <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h4 className="text-lg font-extrabold text-slate-950 wrap-anywhere">{gene.gene}</h4>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-700">
                {gene.changed === false ? "No clear change" : <><Dot side={side} /><span className="truncate">Higher in {names[side]}</span></>}
              </p>
            </div>
            {gene.donors_a.length ? <DownloadMenu ariaLabel={`Download ${gene.gene} donors`} items={[
              { label: "Figure", format: "SVG", onSelect: () => downloadSvg(donors.current!, `differential-${gene.gene}-expression.svg`) },
              { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(donors.current!, `differential-${gene.gene}-expression.png`, 4) },
            ]} /> : null}
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Average {gene.mean_a.toFixed(2)} in {a} and {gene.mean_b.toFixed(2)} in {b}.{gene.q_value !== undefined ? ` Adjusted p = ${formatP(gene.q_value)}.` : ""}
          </p>
          {gene.donors_a.length ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-white p-2">
              <DonorPlot row={gene} name={gene.gene} measure="Expression" report={report} svgRef={donors} />
              <p className="pb-1 text-center text-xs text-slate-500">{paired ? "Each line is one donor" : "Each dot is one donor; the bar is the average"}</p>
            </div>
          ) : null}
          <h5 className="mt-4 text-sm font-bold text-slate-900">Likely regulators</h5>
          {regulators.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {regulators.map(row => (
                <button key={row.regulator} type="button" title={`Show ${row.regulator} under Regulators that change`} onClick={() => onPickRegulator(row.regulator)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm font-semibold text-slate-800 hover:border-brand hover:text-brand max-sm:min-h-11">
                  {row.changed === false ? <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: UNCHANGED }} /> : <Dot side={sideOf(row.difference)} />}{row.regulator}
                </button>
              ))}
            </div>
          ) : <p className="mt-1 text-sm text-slate-600">None found in these networks.</p>}
        </div>
      </div>
      <p className={`mt-5 border-t border-slate-200 pt-3 ${note}`}>
        {report.known_regulators?.length ? "Diamonds are known regulators. " : ""}{genes.tested ? "Gray means no clear change across donors. " : "These differences are not tested. "}Only the {genes.rows.length} genes chosen for this analysis are shown, not the whole genome.
      </p>
    </InsightPanel>
  );
}

/* -------------------------------- pathways ------------------------------- */

const pathwayKey = (row: GroupPathway) => `${row.side}${row.id}`;

function PathwayPlot({ rows, names, selected, onSelect, svgRef }: {
  rows: GroupPathway[];
  names: { a: string; b: string };
  selected: string;
  onSelect: (key: string) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const [width, measure] = useContainerWidth();
  const w = Math.max(300, width || 640);
  const [rowHeight, headHeight, right] = [44, 34, 60];
  const sides = (["b", "a"] as const).map(side => ({ side, rows: rows.filter(row => row.side === side) })).filter(group => group.rows.length);
  const tops = sides.map((_, i) => sides.slice(0, i).reduce((sum, group) => sum + headHeight + group.rows.length * rowHeight + 10, 0));
  const height = sides.reduce((sum, group) => sum + headHeight + group.rows.length * rowHeight + 10, 0) + 18;
  // Bars count genes on one scale, so a longer bar is always more genes.
  const most = Math.max(...rows.map(row => row.size));
  const x = (genes: number) => 8 + (genes / most) * (w - 8 - right);
  return (
    <div ref={measure}>
      <svg ref={svgRef} viewBox={`0 0 ${w} ${height}`} className="block w-full" role="group" aria-label={`Pathways that change between ${names.a} and ${names.b}`} fontSize={12} fill={FIG_INK} style={{ fontFamily: FIG_FONT, fontVariantNumeric: "tabular-nums" }}>
        {sides.map(({ side, rows: listed }, i) => (
          <g key={side} transform={`translate(0 ${tops[i]})`}>
            <circle cx={13} cy={14} r={5} fill={GROUP_COLORS[side]} />
            <text x={23} y={18} fontWeight="bold">Higher in {short(names[side], Math.floor(w / 9) - 12)}</text>
            {listed.map((row, index) => {
              const y = headHeight + index * rowHeight;
              const active = pathwayKey(row) === selected;
              const count = `${row.genes.length} of ${row.size}`;
              return (
                <g
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  aria-label={`${row.name}, ${count} genes higher in ${names[side]}`}
                  onClick={() => onSelect(pathwayKey(row))}
                  onKeyDown={event => onEnter(event, () => onSelect(pathwayKey(row)))}
                  className="group cursor-pointer outline-none"
                >
                  <title>{`${row.name}: ${count} genes`}</title>
                  <rect data-ui x={1} y={y - 3} width={w - 2} height={rowHeight - 2} rx={7} className={active ? "fill-brand-soft" : "fill-transparent group-hover:fill-slate-50 group-focus-visible:fill-slate-100"} />
                  <text x={8} y={y + 13} fontWeight={active ? "bold" : "normal"} data-export-weight="normal">{short(row.name, Math.floor((w - 16) / 7.2))}</text>
                  <rect x={8} y={y + 21} width={x(row.size) - 8} height={10} rx={2} fill={FIG_GRID} />
                  <rect x={8} y={y + 21} width={x(row.genes.length) - 8} height={10} rx={2} fill={GROUP_COLORS[side]} />
                  <path d={`M${x(row.expected * row.size)} ${y + 18}v16`} stroke="white" strokeWidth={4} /><path d={`M${x(row.expected * row.size)} ${y + 18}v16`} stroke={FIG_INK} strokeWidth={1.5} />
                  <text x={x(row.size) + 8} y={y + 30} fontWeight="bold">{count}</text>
                </g>
              );
            })}
          </g>
        ))}
        <path d={`M10 ${height - 17}v14`} stroke={FIG_INK} strokeWidth={1.5} />
        <text x={18} y={height - 5} fill={FIG_MUTED}>Number expected by chance</text>
      </svg>
    </div>
  );
}

function GeneChips({ genes, onPick }: { genes: string[]; onPick: (gene: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {genes.map(gene => (
        <button key={gene} type="button" title={`Show ${gene} under Genes that change`} onClick={() => onPick(gene)} className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-sm font-medium text-slate-800 hover:border-brand hover:text-brand max-sm:min-h-11">{gene}</button>
      ))}
    </div>
  );
}

function PathwaysPanel({ report, onPickGene }: { report: GroupReport; onPickGene: (gene: string) => void }) {
  const { group_a: a, group_b: b } = report.comparison;
  const names = { a, b };
  const pathways = report.pathways!;
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const figure = useRef<SVGSVGElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  const found = groupPathways(pathways);
  // Keep the clearest of both groups when the list is cut.
  const strongest = new Set([...found].sort((x, y) => x.p_value - y.p_value).slice(0, FIRST_PATHWAYS).map(pathwayKey));
  const rows = all ? found : found.filter(row => strongest.has(pathwayKey(row)));
  const row = rows.find(item => pathwayKey(item) === picked) ?? rows[0];
  return (
    <InsightPanel
      title="Pathways that change"
      description="What the genes that change have in common. Select a pathway to see its genes."
      aside={row ? (
        <DownloadMenu ariaLabel="Download pathways that change" items={[
          { label: "Figure", format: "SVG", onSelect: () => downloadSvg(figure.current!, "differential-pathways.svg") },
          { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(figure.current!, "differential-pathways.png", 4) },
          { label: "All pathways", format: "CSV", onSelect: () => downloadCsv("differential-pathways.csv", pathwayTable(report)) },
        ]} />
      ) : undefined}
    >
      {!pathways.available ? <InsightEmptyState title="Pathways are not available here" detail={pathwayUnavailable(pathways)} />
      : !row ? <InsightEmptyState title="No pathway stands out" detail={`The genes that change are spread over many pathways.${pathways.a.background < 500 ? ` With only ${pathways.a.background} known genes, this is common.` : ""}`} />
      : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <PathwayPlot rows={rows} names={names} selected={pathwayKey(row)} onSelect={setPicked} svgRef={figure} />
            {found.length > FIRST_PATHWAYS ? (
              <button type="button" className={`${link} mt-2 text-sm max-sm:min-h-11`} aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the top ${FIRST_PATHWAYS}` : `Show all ${found.length}`}</button>
            ) : null}
          </div>
          <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5" aria-live="polite">
            <h4 className="text-lg font-extrabold leading-6 text-slate-950 wrap-anywhere">{row.name}</h4>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {row.genes.length} of its {row.size} analyzed genes {row.genes.length === 1 ? "is" : "are"} higher in {names[row.side]}. By chance it would be about {Math.round(row.expected * row.size)}. Adjusted p = {formatP(row.q_value)}.
            </p>
            <h5 className="mt-4 flex items-center gap-1.5 text-sm font-bold text-slate-900"><Dot side={row.side} />Higher in {short(names[row.side], 24)}</h5>
            <GeneChips genes={row.genes} onPick={onPickGene} />
            {row.others.length ? <><h5 className="mt-4 text-sm font-bold text-slate-900">The other genes</h5><GeneChips genes={row.others} onPick={onPickGene} /></> : null}
            {row.similar.length ? (
              <p className="mt-4 text-sm leading-6 text-slate-600">Nearly the same genes: {row.similar.slice(0, 3).join("; ")}{row.similar.length > 3 ? `; and ${row.similar.length - 3} more` : ""}.</p>
            ) : null}
            <a className={`${link} mt-4 inline-block text-sm`} href={pathwayUrl(row)} target="_blank" rel="noreferrer">Open in {PATHWAY_SOURCE_NAMES[row.source]}</a>
          </div>
        </div>
      )}
      {pathways.available ? (
        <p className={`mt-5 border-t border-slate-200 pt-3 ${note}`}>
          Compared with the {pathways.a.background} known genes in this analysis, not the whole genome. {report.genes?.tested ? "" : "Without enough donors, genes are chosen by the size of their difference only. "}Pathways from Reactome {pathways.sources.reactome.version} and Gene Ontology ({pathways.sources.go.version}).
        </p>
      ) : null}
    </InsightPanel>
  );
}

/* ---------------------------------- page --------------------------------- */

function Summary({ report }: { report: GroupReport }) {
  const { regulators, edges, genes } = report;
  if (!regulators || !edges || !genes) return null;
  const minimum = defaultAgreement(edges, false);
  const found = agreedEdges(edges, minimum, false).length;
  const share = noiseShare(edges, minimum, false);
  const count = (rows: { changed?: boolean }[]) => rows.filter(row => row.changed).length;
  const items = [
    { id: SECTIONS.genes, title: "Genes", value: genes.tested ? `${count(genes.rows)} of ${genes.rows.length}` : String(genes.rows.length), detail: genes.tested ? "change their expression" : "compared, not tested" },
    ...(report.pathways?.available ? [{ id: SECTIONS.pathways, title: "Pathways", value: String(groupPathways(report.pathways).length), detail: "stand out among these genes" }] : []),
    { id: SECTIONS.regulators, title: "Regulators", value: regulators.tested ? `${count(regulators.rows)} of ${regulators.rows.length}` : String(regulators.rows.length), detail: regulators.tested ? "change their activity" : "compared, not tested" },
    { id: SECTIONS.edges, title: "Edges", value: String(found), detail: share === null || !found ? "change" : `change, about ${Math.round(found * share)} may be noise` },
  ];
  return (
    <div className={`grid gap-3 sm:grid-cols-2 ${items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      {items.map(item => (
        <button key={item.id} type="button" onClick={() => jumpTo(item.id)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-3 text-left hover:border-brand">
          <span className="block text-xs font-semibold text-slate-500">{item.title}</span>
          <span className="mt-0.5 block text-2xl font-extrabold tabular-nums text-slate-950">{item.value}</span>
          <span className="block text-sm text-slate-600">{item.detail}</span>
        </button>
      ))}
    </div>
  );
}

export default function GroupComparisonSection({ report, failed, onRetry, running, methodName, onShowNetwork }: {
  report: GroupReport | null;
  failed: boolean;
  onRetry: () => void;
  /** Whether any method is still queued or running. */
  running: boolean;
  methodName: (id: string) => string;
  onShowNetwork?: (gene: string, side: GroupSide) => void;
}) {
  const [regulator, setRegulator] = useState<string | null>(null);
  const [gene, setGene] = useState<string | null>(null);
  if (failed) return (
    <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
      The differential network analysis could not be loaded. <button type="button" className={link} onClick={onRetry}>Try again</button>
    </div>
  );
  if (!report) return <p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Comparing the groups…</p>;

  const { comparison, methods, completed_methods: done, sat_out: satOut = [] } = report;
  const waiting = running && done.length < methods.length;
  return (
    <div className="space-y-5">
      {waiting ? (
        <p role="status" className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-slate-200 border-t-brand" />
          {done.length} of {methods.length} methods finished
        </p>
      ) : null}
      <Summary report={report} />
      {satOut.length ? <Notice>{satOut.map(methodName).join(", ")} could not build both networks and {satOut.length === 1 ? "is" : "are"} left out here.</Notice> : null}
      {comparison.edges && !comparison.edges.available ? (
        <InsightEmptyState title="The groups share too few genes" detail={`Only ${comparison.edges.gene_count} genes are expressed in enough cells of both groups. Try a larger gene set or more cells.`} />
      ) : !report.regulators || !report.edges ? (
        <InsightEmptyState
          title={waiting ? "The first comparison is on its way" : "No method finished the comparison"}
          detail={waiting ? "Results appear here when the first method finishes, and update as others do." : "Rerun a method under Analysis details to compare the groups."}
        />
      ) : (
        <>
          {report.genes ? <div id={SECTIONS.genes} className="scroll-mt-20"><GenesPanel report={report} picked={gene} setPicked={setGene} onPickRegulator={name => { setRegulator(name); jumpTo(SECTIONS.regulators); }} /></div> : null}
          {report.pathways ? <div id={SECTIONS.pathways} className="scroll-mt-20"><PathwaysPanel report={report} onPickGene={name => { setGene(name); jumpTo(SECTIONS.genes); }} /></div> : null}
          <div id={SECTIONS.regulators} className="scroll-mt-20"><RegulatorsPanel report={report} picked={regulator} setPicked={setRegulator} onShowNetwork={onShowNetwork} /></div>
          <div id={SECTIONS.edges} className="scroll-mt-20"><EdgesPanel report={report} methodName={methodName} /></div>
        </>
      )}
    </div>
  );
}
