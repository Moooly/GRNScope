"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { GROUP_COLORS } from "../../_lib/groupColors";
import {
  agreedEdges, defaultAgreement, donorsAgreeing, edgeTable, formatP, geneTable, groupPathways, headlineRegulators, noiseShare, pathwayTable, regulatorTable,
  type GroupEdge, type GroupGene, type GroupPathway, type GroupRegulator, type GroupReport, type GroupSide, type ReportEdges,
} from "../_lib/groupComparison";
import { layoutEdges, type Point } from "../_lib/edgeLayout";
import { PATHWAY_SOURCE_NAMES, pathwayUnavailable, pathwayUrl } from "../_lib/pathways";
import DifferentialScatter from "./DifferentialScatter";
import DownloadMenu from "./DownloadMenu";
import { FIG_FONT, FIG_GRID, FIG_INK, FIG_MUTED, FIG_RULE, HELP_TRIGGER_CLASS, field, link, note, short } from "./figureTheme";
import { HelpDialog, InsightEmptyState, InsightPanel, useContainerWidth } from "./InsightPrimitives";
import { useFileDownloads } from "./OutputExportContext";

const FIRST_REGULATORS = 15;
const FIRST_TARGETS = 8;
const FIRST_PATHWAYS = 12;
const MAX_DRAWN_EDGES = 80;
/** Standard deviations below which a regulator’s own level counts as unchanged. */
const SAME_EXPRESSION = 0.2;

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const UNCHANGED = "#8a949e";
const SECTIONS = { regulators: "differential-regulators", edges: "differential-edges", genes: "differential-genes", pathways: "differential-pathways" };

const signed = (value: number) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(2)}`;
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
  const [left, right, top, rowHeight] = narrow ? [84, 16, 46, 32] : [96, 24, 46, 28];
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
          return (
            <g
              key={row.regulator}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              aria-label={`${row.regulator}, higher in ${names[sideOf(row.difference)]}, difference ${Math.abs(row.difference).toFixed(2)}`}
              onClick={() => onSelect(row.regulator)}
              onKeyDown={event => onEnter(event, () => onSelect(row.regulator))}
              className="group cursor-pointer outline-none"
            >
              <title>{`${row.regulator}: ${row.difference > 0 ? "+" : "−"}${Math.abs(row.difference).toFixed(2)}${row.low === undefined ? "" : ` (95% interval ${row.low.toFixed(2)} to ${row.high?.toFixed(2)})`}`}</title>
              <rect data-ui x={1} y={y - rowHeight / 2} width={w - 2} height={rowHeight} rx={7} className={active ? "fill-brand-soft" : "fill-transparent group-hover:fill-slate-50 group-focus-visible:fill-slate-100"} />
              <text x={left - 12} y={y + 4} textAnchor="end" fontWeight={active ? "bold" : "normal"} data-export-weight="normal">{short(row.regulator, 11)}</text>
              {row.low !== undefined && row.high !== undefined ? <path d={`M${x(row.low)} ${y}H${x(row.high)}`} stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
              <circle cx={x(row.difference)} cy={y} r={5.5} fill={color} stroke="white" strokeWidth={1.5} />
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
  const own = row.expression_difference;
  const targets = allTargets ? row.targets : row.targets.slice(0, FIRST_TARGETS);
  const file = `differential-${row.regulator}`;
  const ownText = Math.abs(own) < SAME_EXPRESSION ? "Its own expression is about the same in both groups."
    : sideOf(own) === side ? "Its own expression is higher there too."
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
  const scatter = useRef<SVGSVGElement>(null);
  const figure = useRef<SVGSVGElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  // With nothing significant, an empty chart would hide what was tested.
  const showAll = all || !changed;
  const listed = headlineRegulators(regulators.rows, regulators.tested, showAll);
  const strongest = new Set([...listed].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference)).slice(0, FIRST_REGULATORS).map(r => r.regulator));
  const rows = expanded ? listed : listed.filter(row => strongest.has(row.regulator));
  const top = [...rows].sort((x, y) => Math.abs(y.difference) - Math.abs(x.difference))[0];
  const row = regulators.rows.find(item => item.regulator === picked) ?? top;
  const points = [...regulators.rows]
    .sort((x, y) => Math.abs(y.difference) + Math.abs(y.expression_difference) - Math.abs(x.difference) - Math.abs(x.expression_difference))
    .map(item => ({
      id: item.regulator, x: item.expression_difference, y: item.difference,
      color: item.changed === false ? UNCHANGED : GROUP_COLORS[sideOf(item.difference)],
      description: `${item.regulator}: activity ${signed(item.difference)}, own expression ${signed(item.expression_difference)}`,
    }));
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
          { label: "Expression and activity", format: "SVG", onSelect: () => downloadSvg(scatter.current!, "differential-expression-activity.svg") },
          { label: "Expression and activity", format: "PNG", onSelect: () => downloadSvgPng(scatter.current!, "differential-expression-activity.png", 4) },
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
              <h4 className="mt-7 text-sm font-bold text-slate-900">Does the regulator itself change too?</h4>
              <p className="mb-2 mt-1 text-sm leading-6 text-slate-600">Far from the center on both axes: the regulator and its targets both change. Near the vertical line: only its targets do.</p>
              <DifferentialScatter points={points} reference="zero" xLabel={`Own expression, ${short(b, 16)} minus ${short(a, 16)} (SD)`} yLabel="Activity difference (SD)" label="Activity difference against own expression difference of each regulator" selected={row.regulator} onSelect={setPicked} svgRef={scatter} />
            </div>
            <RegulatorDetail key={row.regulator} row={row} report={report} onShowNetwork={onShowNetwork} />
          </div>
          <p className={`mt-5 border-t border-slate-200 pt-3 ${note}`}>
            Activity is the average expression of a regulator’s likely targets, not of the regulator itself.
            {regulators.tested ? " Lines show 95% intervals across donors." : ""} Regulators that share targets often change together, so start with those whose own expression changes too. SD is one standard deviation across all cells.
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
const [NET_W, NET_H] = [760, 560];

function EdgeNetwork({ edges, points, names, regulators, selected, onSelect, svgRef }: {
  edges: GroupEdge[];
  points: Map<string, Point>;
  names: { a: string; b: string };
  regulators: Set<string>;
  selected: string | null;
  onSelect: (key: string | null) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const id = useId().replaceAll(":", "");
  const active = edges.find(edge => edgeKey(edge) === selected);
  const near = active ? new Set([active.source, active.target]) : null;
  return (
    <svg ref={svgRef} viewBox={`0 0 ${NET_W} ${NET_H}`} role="img" aria-label={`Network of ${edges.length} edges that differ between ${names.a} and ${names.b}. The table lists them.`} className="block w-full min-w-[620px]" fontSize={12} fill={FIG_INK} style={{ fontFamily: FIG_FONT }}>
      <defs>
        {(["a", "b"] as const).map(side => (
          <marker key={side} id={`${id}${side}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0L8 4L0 8Z" fill={GROUP_COLORS[side]} />
          </marker>
        ))}
      </defs>
      {edges.map(edge => {
        const [from, to] = [points.get(edge.source)!, points.get(edge.target)!];
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const gap = Math.min(9, length / 3);
        const [dx, dy] = [((to.x - from.x) / length) * gap, ((to.y - from.y) / length) * gap];
        const line = `M${from.x + dx} ${from.y + dy}L${to.x - dx} ${to.y - dy}`;
        const key = edgeKey(edge);
        return (
          <g key={key} className="cursor-pointer" onClick={() => onSelect(key === selected ? null : key)}>
            <title>{`${edge.source} ${edge.directed ? "→" : "–"} ${edge.target}: stronger in ${names[edge.side]}, ${plural(edge.methods.length, "method")}`}</title>
            <path d={line} stroke={GROUP_COLORS[edge.side]} strokeWidth={key === selected ? 4 : 0.8 + edge.methods.length * 0.6} strokeOpacity={near && key !== selected ? 0.2 : 0.8} markerEnd={edge.directed ? `url(#${id}${edge.side})` : undefined} />
            <path data-ui d={line} stroke="transparent" strokeWidth={14} />
          </g>
        );
      })}
      {[...points].map(([gene, p]) => (
        <g key={gene} opacity={near && !near.has(gene) ? 0.35 : 1} pointerEvents="none">
          {regulators.has(gene)
            ? <path d={`M${p.x} ${p.y - 7.5}l7.5 7.5l-7.5 7.5l-7.5 -7.5z`} fill="#102e43" stroke="white" strokeWidth={1.5} />
            : <circle cx={p.x} cy={p.y} r={5} fill="#7b8794" stroke="white" strokeWidth={1.5} />}
          <text x={p.x} y={p.y + 19} textAnchor="middle" stroke="white" strokeWidth={3} paintOrder="stroke" fontWeight={regulators.has(gene) ? "bold" : "normal"}>{gene}</text>
        </g>
      ))}
      <g transform={`translate(12 ${NET_H - 10})`} fontSize={12}>
        <path d="M0 -4h22" stroke={GROUP_COLORS.a} strokeWidth={3} /><text x={28}>Stronger in {short(names.a, 18)}</text>
        <path d="M205 -4h22" stroke={GROUP_COLORS.b} strokeWidth={3} /><text x={233}>Stronger in {short(names.b, 18)}</text>
        {regulators.size ? <><path d="M418 -11l7 7l-7 7l-7 -7z" fill="#102e43" /><text x={431}>Known regulator</text></> : null}
      </g>
    </svg>
  );
}

function EdgeReliability({ edges, found, minimum, all, names }: { edges: ReportEdges; found: number; minimum: number; all: boolean; names: { a: string; b: string } }) {
  const share = noiseShare(edges, minimum, all);
  const { similarity } = edges;
  if (share === null || !similarity) return <p className="min-w-0 flex-1 basis-72 text-sm leading-6 text-slate-600">{found ? "How many of these changes are noise could not be estimated here." : ""}</p>;
  const noise = Math.round(found * share);
  return (
    <>
      {found ? (
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm text-slate-700"><strong className="text-slate-950">{plural(found, "edge")}</strong> {found === 1 ? "changes" : "change"}. About <strong className="text-slate-950">{noise}</strong> may be noise.</p>
          <p className={`mt-1 text-sm font-semibold ${share < 0.2 ? "text-emerald-800" : share < 0.5 ? "text-amber-800" : "text-rose-700"}`}>
            {share < 0.2 ? "Most of these changes are likely real." : share < 0.5 ? "Many are likely real, but not all." : "Treat single edges as weak leads."}
          </p>
        </div>
      ) : null}
      <div className="min-w-0 flex-1 basis-80">
        <p className="mb-1.5 text-xs font-semibold text-slate-700">Strongest edges in common</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-sm">
          {([[`${short(names.a, 14)} and ${short(names.b, 14)}`, similarity.between, "bg-brand"], ["Two halves of one group", similarity.within, "bg-slate-300"]] as const).map(([label, value, color]) => (
            <div key={label} className="contents">
              <dt className="text-slate-600">{label}</dt>
              <dd className="flex items-center gap-2 font-bold tabular-nums text-slate-950">
                <span aria-hidden="true" className={`h-2.5 rounded-r ${color}`} style={{ width: `${value * 80}%`, minWidth: value ? 3 : 0 }} />{Math.round(value * 100)}%
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}

function EdgeRanks({ edge, edges, names, methodName }: { edge: GroupEdge; edges: ReportEdges; names: { a: string; b: string }; methodName: (id: string) => string }) {
  const place = (rank: number | null) => rank === null ? `below ${edges.weak_rank}` : Number(rank.toFixed(1)).toString();
  return (
    <div className="bg-brand-tint/60 px-3 pb-3 pt-1">
      <p className="mb-1.5 text-xs leading-5 text-slate-600">Rank among all possible regulators of the gene. 1 is the strongest.</p>
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-slate-500"><tr><th className="py-1 font-medium">Method</th>{(["a", "b"] as const).map(side => <th key={side} className="max-w-24 py-1 pl-2 font-medium"><Group side={side} name={names[side]} /></th>)}</tr></thead>
        <tbody>
          {edges.methods.map(method => (
            <tr key={method} className={edge.methods.includes(method) ? "font-semibold text-slate-900" : "text-slate-500"}>
              <td className="py-0.5">{methodName(method)}</td>
              {(edge.ranks[method] ?? [null, null]).map((rank, i) => <td key={i} className="py-0.5 pl-2">{place(rank)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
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
  const figure = useRef<SVGSVGElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { downloadSvg, downloadSvgPng, downloadCsv } = useFileDownloads();
  const [everyGene, setEveryGene] = useState(false);
  const minimum = Math.min(choice ?? defaultAgreement(edges, everyGene), edges.methods.length);
  const found = useMemo(() => agreedEdges(edges, minimum, everyGene), [edges, minimum, everyGene]);
  const someWithout = edges.changed.some(edge => !edge.regulator);
  const shared = edges.shared[everyGene ? "all" : "regulator"][minimum - 1];
  const drawn = useMemo(() => found.slice(0, MAX_DRAWN_EDGES), [found]);
  const points = useMemo(() => new Map(
    [...layoutEdges(drawn, NET_W - 110, NET_H - 90)].map(([gene, p]) => [gene, { x: p.x + 55, y: p.y + 22 }] as const),
  ), [drawn]);
  const regulators = useMemo(() => new Set(report.known_regulators ?? []), [report]);
  const rows = showAll ? found : drawn;
  const select = (key: string | null) => {
    setSelected(key);
    if (!key) return;
    // Bring the row into view inside the list only, never the whole page.
    requestAnimationFrame(() => {
      const box = list.current;
      const row = box?.querySelector<HTMLElement>('[aria-expanded="true"]');
      if (box && row) box.scrollTo({ top: row.offsetTop - 48, behavior: "smooth" });
    });
  };
  return (
    <InsightPanel
      title="Edges that change"
      description={`${someWithout && !everyGene ? "Edges of known regulators that are" : "Edges that are"} strong in one group and far weaker in the other. Select one for details.`}
      aside={found.length ? (
        <DownloadMenu ariaLabel="Download edges that change" items={[
          { label: "Figure", format: "SVG", onSelect: () => downloadSvg(figure.current!, "differential-edges.svg") },
          { label: "Figure", format: "PNG", onSelect: () => downloadSvgPng(figure.current!, "differential-edges.png", 4) },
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
        <EdgeReliability edges={edges} found={found.length} minimum={minimum} all={everyGene} names={names} />
      </div>
      {!found.length ? (
        <InsightEmptyState title="No edges changed at this setting" detail={edges.methods.length > 1 && minimum > 1 ? "Try fewer agreeing methods." : "The networks of the two groups share their strongest edges."} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <div className="overflow-x-auto overscroll-x-contain rounded-2xl border border-slate-200 bg-white" tabIndex={0} role="region" aria-label="Network of edges that change">
              <EdgeNetwork edges={drawn} points={points} names={names} regulators={regulators} selected={selected} onSelect={select} svgRef={figure} />
            </div>
            {found.length > drawn.length ? <p className={`mt-2 ${note}`}>The figure draws the {drawn.length} best-supported edges. The table and CSV include all {found.length}.</p> : null}
          </div>
          <div ref={list} className="relative max-h-[34rem] min-w-0 overflow-y-auto rounded-2xl border border-slate-200" tabIndex={0} role="region" aria-label="Edges that change">
            <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_3.5rem] gap-2 border-b border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-500">
              <span className="self-end">Edge</span>
              <span className="col-span-2 text-center">Correlation in</span>
              <span className="self-end text-right">Methods</span>
              <span />{(["a", "b"] as const).map(side => <span key={side} className="flex min-w-0 justify-end"><Group side={side} name={names[side]} /></span>)}<span />
            </div>
            <ul>
              {rows.map(edge => {
                const key = edgeKey(edge);
                const open = key === selected;
                return (
                  <li key={key} className="border-b border-slate-100 last:border-0">
                    <button type="button" aria-expanded={open} onClick={() => setSelected(open ? null : key)} className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_3.5rem] items-center gap-2 px-3 py-2 text-left text-sm max-sm:min-h-11 ${open ? "bg-brand-tint/60" : "hover:bg-slate-50"} focus-visible:-outline-offset-2`}>
                      <span className="font-semibold text-slate-900 wrap-anywhere max-sm:col-span-full"><span className="sr-only">Stronger in {names[edge.side]}: </span>{edge.source} <span className="text-slate-400">{edge.directed ? "→" : "–"}</span> {edge.target}</span>
                      <span className="sm:hidden" />
                      {(["a", "b"] as const).map((side, i) => (
                        <span key={side} className={`flex items-center justify-end gap-1.5 tabular-nums ${side === edge.side ? "font-bold text-slate-950" : "text-slate-500"}`}>
                          {side === edge.side ? <Dot side={side} /> : null}{correlationText(edge.correlation[i])}
                        </span>
                      ))}
                      <span className="text-right tabular-nums text-slate-700">{edge.methods.length} of {edges.methods.length}</span>
                    </button>
                    {open ? <EdgeRanks edge={edge} edges={edges} names={names} methodName={methodName} /> : null}
                  </li>
                );
              })}
            </ul>
            {found.length > rows.length ? <button type="button" className={`${link} w-full py-3 text-sm`} onClick={() => setShowAll(true)}>Show all {found.length}</button> : null}
          </div>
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
            reference="diagonal"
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
  const x = (share: number) => 8 + share * (w - 8 - right);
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
                  <rect x={8} y={y + 21} width={x(1) - 8} height={10} rx={2} fill={FIG_GRID} />
                  <rect x={8} y={y + 21} width={x(row.share) - 8} height={10} rx={2} fill={GROUP_COLORS[side]} />
                  <path d={`M${x(row.expected)} ${y + 18}v16`} stroke="white" strokeWidth={4} /><path d={`M${x(row.expected)} ${y + 18}v16`} stroke={FIG_INK} strokeWidth={1.5} />
                  <text x={x(1) + 8} y={y + 30} fontWeight="bold">{count}</text>
                </g>
              );
            })}
          </g>
        ))}
        <path d={`M10 ${height - 17}v14`} stroke={FIG_INK} strokeWidth={1.5} />
        <text x={18} y={height - 5} fill={FIG_MUTED}>Share among all analyzed genes</text>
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
              {row.genes.length} of its {row.size} analyzed genes {row.genes.length === 1 ? "is" : "are"} higher in {names[row.side]}. Among all genes it is {Math.round(row.expected * 100)}%. Adjusted p = {formatP(row.q_value)}.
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
    { id: SECTIONS.regulators, title: "Regulators", value: regulators.tested ? `${count(regulators.rows)} of ${regulators.rows.length}` : String(regulators.rows.length), detail: regulators.tested ? "change their activity" : "compared, not tested" },
    { id: SECTIONS.edges, title: "Edges", value: String(found), detail: share === null || !found ? "change" : `change, about ${Math.round(found * share)} may be noise` },
    { id: SECTIONS.genes, title: "Genes", value: genes.tested ? `${count(genes.rows)} of ${genes.rows.length}` : String(genes.rows.length), detail: genes.tested ? "change their expression" : "compared, not tested" },
    ...(report.pathways?.available ? [{ id: SECTIONS.pathways, title: "Pathways", value: String(groupPathways(report.pathways).length), detail: "stand out among these genes" }] : []),
  ];
  return (
    <div className={`mt-5 grid basis-full gap-3 sm:grid-cols-2 ${items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      {items.map(item => (
        <button key={item.id} type="button" onClick={() => jumpTo(item.id)} className="cursor-pointer rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-left hover:border-brand">
          <span className="block text-xs font-semibold text-slate-500">{item.title}</span>
          <span className="mt-0.5 block text-2xl font-extrabold tabular-nums text-slate-950">{item.value}</span>
          <span className="block text-sm text-slate-600">{item.detail}</span>
        </button>
      ))}
    </div>
  );
}

function HowItWorks({ report, onClose }: { report: GroupReport; onClose: () => void }) {
  const id = useId();
  const { group_a: a, group_b: b, edges } = report.comparison;
  return (
    <HelpDialog titleId={`${id}t`} summaryId={`${id}s`} title="How groups are compared" summary="What each part shows, and how far to trust it." closeLabel="Close" onClose={onClose}>
      <div className="space-y-5">
        <section>
          <h4 className="font-bold text-slate-950">Regulators that change</h4>
          <p className="mt-1">Each regulator is scored by the expression of its likely targets. A gene is a likely target of its three best-ranked known regulators, averaged over the methods, in the network of either group. Targets that fall when the regulator rises count in reverse.</p>
          <p className="mt-2">Scores are averaged for each donor, and donors are what the t-test compares. Thousands of cells from one person are still one person. A regulator is marked as changed when its adjusted p-value (Benjamini–Hochberg) is below 0.05 and the difference is at least 0.2 standard deviations.</p>
        </section>
        <section>
          <h4 className="font-bold text-slate-950">Edges that change</h4>
          <p className="mt-1">Each method builds one network for {a} and one for {b}, using the same genes and {edges ? `${edges.cells_per_group.toLocaleString()} cells from each group` : "the same number of cells"}{report.comparison.design?.kind === "paired" ? ", with the same number from each donor" : ""}. Without this, the larger group would seem to have clearer edges.</p>
          <p className="mt-2">An edge changes when its average rank among a gene’s possible regulators is {report.edges?.strong_rank ?? 5} or better in one group and below {report.edges?.weak_rank ?? 20} in the other. An arrow means a method reported that direction from a known regulator. The correlation (Spearman) is measured inside each donor and then averaged.</p>
          <p className="mt-2">Each group is also split into two random halves with their own networks. Edges that “change” between two halves of the same group are noise. Their number, next to the number between halves of different groups, gives the share that may be noise.</p>
        </section>
        <section>
          <h4 className="font-bold text-slate-950">Genes that change</h4>
          <p className="mt-1">Expression is averaged for each donor and tested like the regulators. Only the genes selected for this analysis are included, not the whole genome.</p>
        </section>
        <section>
          <h4 className="font-bold text-slate-950">Pathways that change</h4>
          <p className="mt-1">The genes higher in each group are compared with all known genes in this analysis. A pathway is shown when it holds more of them than expected by chance (hypergeometric test, adjusted p below 0.05, at least 3 genes). Pathways with mostly the same genes are shown once. With few genes, real pathways are easily missed.</p>
        </section>
        <section>
          <h4 className="font-bold text-slate-950">What this cannot show</h4>
          <p className="mt-1">These are statistical links, not proof that one gene controls another. Differences in cell mixture, batch, sex or age between the groups can also cause changes.</p>
        </section>
      </div>
    </HelpDialog>
  );
}

export default function GroupComparisonSection({ report, failed, onRetry, running, methodName, onShowNetwork, onOpenGroup }: {
  report: GroupReport | null;
  failed: boolean;
  onRetry: () => void;
  /** Whether any method is still queued or running. */
  running: boolean;
  methodName: (id: string) => string;
  onShowNetwork?: (gene: string, side: GroupSide) => void;
  /** Opens the results of one group. */
  onOpenGroup?: (side: GroupSide) => void;
}) {
  const [help, setHelp] = useState(false);
  const [regulator, setRegulator] = useState<string | null>(null);
  const [gene, setGene] = useState<string | null>(null);
  if (failed) return (
    <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
      The differential network analysis could not be loaded. <button type="button" className={link} onClick={onRetry}>Try again</button>
    </div>
  );
  if (!report) return <p role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Comparing the groups…</p>;

  const { comparison, methods, completed_methods: done, sat_out: satOut = [] } = report;
  const { group_a: a, group_b: b, design } = comparison;
  const donors = design && design.kind !== "none"
    ? design.kind === "paired" ? `the same ${design.donors_a.length} donors in both groups`
      : `${design.donors_a.length} and ${design.donors_b.length} donors` : null;
  const waiting = running && done.length < methods.length;
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="min-w-0">
          <h2 className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xl font-extrabold text-slate-950">
            {(["a", "b"] as const).map((side, i) => (
              <span key={side} className="contents">
                {i ? <span className="text-sm font-semibold text-slate-500">compared with</span> : null}
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Dot side={side} />
                  {onOpenGroup ? (
                    <button type="button" title={`Open the results of ${side === "a" ? a : b}`} className="wrap-anywhere rounded text-left decoration-2 underline-offset-4 hover:text-brand hover:underline" onClick={() => onOpenGroup(side)}>{side === "a" ? a : b}</button>
                  ) : <span className="wrap-anywhere">{side === "a" ? a : b}</span>}
                </span>
              </span>
            ))}
            <button type="button" className={HELP_TRIGGER_CLASS} aria-label="How groups are compared" onClick={() => setHelp(true)}>?</button>
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            {comparison.cell_type ? `${comparison.cell_type} · ` : ""}
            {comparison.cells_a && comparison.cells_b ? `${comparison.cells_a.toLocaleString()} and ${comparison.cells_b.toLocaleString()} cells` : "Cells are being prepared"}
            {donors ? ` · ${donors}` : ""}
          </p>
        </div>
        {waiting ? (
          <p role="status" className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
            <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-slate-200 border-t-brand" />
            {done.length} of {methods.length} methods finished
          </p>
        ) : null}
        <Summary report={report} />
      </header>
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
          <div id={SECTIONS.regulators} className="scroll-mt-20"><RegulatorsPanel report={report} picked={regulator} setPicked={setRegulator} onShowNetwork={onShowNetwork} /></div>
          <div id={SECTIONS.edges} className="scroll-mt-20"><EdgesPanel report={report} methodName={methodName} /></div>
          {report.genes ? <div id={SECTIONS.genes} className="scroll-mt-20"><GenesPanel report={report} picked={gene} setPicked={setGene} onPickRegulator={name => { setRegulator(name); jumpTo(SECTIONS.regulators); }} /></div> : null}
          {report.pathways ? <div id={SECTIONS.pathways} className="scroll-mt-20"><PathwaysPanel report={report} onPickGene={name => { setGene(name); jumpTo(SECTIONS.genes); }} /></div> : null}
        </>
      )}
      {help ? <HowItWorks report={report} onClose={() => setHelp(false)} /> : null}
    </div>
  );
}
