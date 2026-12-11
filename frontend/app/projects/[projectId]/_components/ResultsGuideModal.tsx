"use client";

import { HelpDialog } from "./InsightPrimitives";

const GUIDE_ITEMS = [
  {
    title: "Algorithm selector",
    body: "Choose which completed algorithms are included in the current result view. Selecting one algorithm shows that method's edges. Selecting two or more algorithms creates a consensus view based on the selected methods.",
  },
  {
    title: "Evidence",
    body: "Controls the minimum mean bootstrap evidence required for a regulation to appear. Evidence averages per-target percentiles across bootstrap runs, so methods with different native score scales can be compared.",
  },
  {
    title: "Confidence level",
    body: "Controls the minimum bootstrap recovery required for an edge to appear. In each with-replacement bootstrap run, an edge is recovered when it ranks within the configured top percentage of retained candidates for its target. Confidence is the share of runs that recover the edge. It measures sensitivity to sampled cells, not uncertainty between donors or causality.",
  },
  {
    title: "Direction confidence",
    body: "Keeps edges only when direction-aware methods agree strongly enough on the arrow direction. Methods that cannot infer direction abstain instead of lowering this confidence.",
  },
  {
    title: "Sign confidence",
    body: "Keeps edges only when enough signed bootstrap recoveries agree with the displayed sign, derived from bootstrap-averaged scores. Sign coverage reports how many recovered samples supplied a nonzero sign. Unsigned methods and legacy results without bootstrap sign data abstain.",
  },
  {
    title: "Minimum supporting methods",
    body: "Used when two or more algorithms are selected. An edge must be supported by at least this many selected algorithms to remain visible.",
  },
];

export default function ResultsGuideModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <HelpDialog
      titleId="results-guide-title"
      summaryId="results-guide-summary"
      title="What do these controls mean?"
      summary="Results settings guide for the Network tab."
      closeLabel="Close results settings guide"
      onClose={onClose}
    >
      <div className="space-y-3">
        {GUIDE_ITEMS.map((item) => (
          <div
            key={item.title}
            className="rounded-xl border border-slate-200 bg-slate-50/80 p-4"
          >
            <h4 className="font-bold text-slate-950">{item.title}</h4>
            <p className="mt-1 text-sm leading-5 text-slate-600">{item.body}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-[#1b75a6]/15 bg-[#f2f9fc] p-4">
        <p className="text-sm leading-5 text-slate-700">
          These controls update only the Network tab. Comparison tools use their
          own clearly labeled settings so an invisible graph filter cannot change
          their conclusions.
        </p>
      </div>
    </HelpDialog>
  );
}
