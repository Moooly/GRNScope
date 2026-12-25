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
  return <div className="tp-lit">
    <select aria-label="Filter edges by literature evidence" value={filter} title={filter === "all" ? undefined : LITERATURE_HELP[filter]}
      onChange={event => onFilterChange(event.target.value as LiteratureFilter)}>
      <option value="all">Literature: all edges ({summary.checkable + summary.unchecked})</option>
      {ORDER.map(status => <option key={status} value={status} disabled={!summary[status]}>{LITERATURE_LABELS[status]} ({summary[status]})</option>)}
    </select>
    <p title="Expected: how many would be reported if each regulator had random targets from this project. Well-studied genes can raise the real count.">{literatureSentence(summary)}</p>
  </div>;
}
