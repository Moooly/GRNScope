"use client";

import { useRef, type ReactNode } from "react";
import { RESULTS_VIEW_LABELS, type ResultsHubView } from "./ResultsHubViewSelector";
import { useScrollReveal } from "./scrollReveal";
import "./resultsMotion.css";

type ResultsHubSectionProps = {
  view: ResultsHubView;
  children: ReactNode;
};

export default function ResultsHubSection({
  view,
  children,
}: ResultsHubSectionProps) {
  const results = useRef<HTMLDivElement>(null);
  useScrollReveal(results);
  return (
    <div
      ref={results}
      id="results-view"
      role="tabpanel"
      aria-labelledby={`results-tab-${view}`}
      className="grn-results mt-6 text-slate-900 max-sm:mt-4"
    >
      <h2 className="sr-only">{RESULTS_VIEW_LABELS[view]} results</h2>
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}
