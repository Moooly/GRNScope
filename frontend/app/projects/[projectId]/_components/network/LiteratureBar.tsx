"use client";

import { LITERATURE_HELP, LITERATURE_LABELS, literatureSentence, type LiteratureFilter, type LiteratureStatus, type LiteratureSummary } from "./literature";

const ORDER: LiteratureStatus[] = ["stronger", "limited", "absent", "unchecked"];

/** The literature filter. The Edges tab shows it in full; elsewhere only an
 * active filter is named, so a shortened network is never unexplained. */
export default function LiteratureBar({ summary, filter, onFilterChange, full }: {
  summary: LiteratureSummary;
  filter: LiteratureFilter;
  onFilterChange: (filter: LiteratureFilter) => void;
  full: boolean;
}) {
  if (!full) return filter === "all" ? null : <div className="tp-lit">
    <button type="button" className="tp-lit-active" onClick={() => onFilterChange("all")} title="Show every edge">
      Literature: {LITERATURE_LABELS[filter]} <span aria-hidden="true">✕</span>
    </button>
  </div>;
  const total = summary.checkable + summary.unchecked;
  const shown = ORDER.filter(status => summary[status] > 0);
  const chip = (key: LiteratureFilter, label: string, count: number, help: string) => <button key={key} type="button" className="tp-lit-chip" aria-pressed={filter === key} title={help}
    onClick={() => onFilterChange(filter === key ? "all" : key)}>
    {key !== "all" && <i className={`is-${key}`} aria-hidden="true" />}{label}<span className="tp-count">{count.toLocaleString()}</span>
  </button>;
  return <div className="tp-lit tp-lit-summary">
    {summary.checkable ? <div className="tp-lit-head">
      <p><b>{summary.stronger.toLocaleString()}</b> of {summary.checkable.toLocaleString()} checkable {summary.checkable === 1 ? "edge" : "edges"} reported in the literature</p>
      <p title="How many would be reported if each regulator had random targets from this project. Well-studied genes can raise the real count.">{summary.expected < 1 ? "Fewer than 1" : `About ${Math.round(summary.expected).toLocaleString()}`} expected by chance</p>
    </div> : <p>{literatureSentence(summary)}</p>}
    {total > 0 && <div className="tp-lit-meter" aria-hidden="true">{shown.map(status => <i key={status} className={`is-${status}`} style={{ flexGrow: summary[status] }} />)}</div>}
    <div className="tp-lit-chips" role="group" aria-label="Filter edges by literature evidence">
      {chip("all", "All", total, "Show every edge")}
      {shown.map(status => chip(status, LITERATURE_LABELS[status], summary[status], LITERATURE_HELP[status]))}
    </div>
  </div>;
}
