"use client";

import type { ReactNode } from "react";
import { RESULTS_VIEW_LABELS, type ResultsHubView } from "./ResultsHubViewSelector";
import "./resultsMotion.css";

type ResultsHubSectionProps = {
  view: ResultsHubView;
  children: ReactNode;
};

export default function ResultsHubSection({
  view,
  children,
}: ResultsHubSectionProps) {
  return (
    <div
      id="results-view"
      // The comparison of two groups opens from the title menu, not from a tab.
      {...(view === "groups" ? {} : { role: "tabpanel", "aria-labelledby": `results-tab-${view}` })}
      className="grn-results mt-6 text-slate-900 max-sm:mt-4"
    >
      <h2 className="sr-only">{RESULTS_VIEW_LABELS[view]} results</h2>
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}
