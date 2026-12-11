"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";

export const RESULTS_VIEW_LABELS = {
  network: "Network",
  agreement: "Comparison",
  trajectory: "Trajectory",
  benchmark: "Benchmark",
  perturbation: "Perturbation",
} as const;

export type ResultsHubView = keyof typeof RESULTS_VIEW_LABELS;

/** The view named in the address (`?view=comparison`), if it is one. */
export function resultsViewFromParam(param: string | null): ResultsHubView | null {
  const match = Object.entries(RESULTS_VIEW_LABELS).find(
    ([, label]) => label.toLowerCase() === param?.toLowerCase(),
  );
  return match ? (match[0] as ResultsHubView) : null;
}

type ResultsHubViewSelectorProps = {
  view: ResultsHubView;
  onChange: (view: ResultsHubView) => void;
  onPrefetch?: (view: ResultsHubView) => void;
  cellOracleReady: boolean;
  cellOracleStatus?: string | null;
  hasTrajectory?: boolean;
  hasGroundTruth?: boolean;
};

type PerturbationAvailability =
  | { kind: "ready" }
  | { kind: "not-selected" }
  | { kind: "running" }
  | { kind: "failed" }
  | { kind: "unavailable" };

function getPerturbationAvailability(
  cellOracleReady: boolean,
  cellOracleStatus?: string | null,
): PerturbationAvailability {
  if (cellOracleReady) return { kind: "ready" };
  if (!cellOracleStatus) return { kind: "not-selected" };
  const normalized = cellOracleStatus.toLowerCase();
  if (normalized === "running" || normalized === "queued") {
    return { kind: "running" };
  }
  if (normalized === "failed" || normalized === "stopped") {
    return { kind: "failed" };
  }
  return { kind: "unavailable" };
}

export default function ResultsHubViewSelector({
  view,
  onChange,
  onPrefetch,
  cellOracleReady,
  cellOracleStatus,
  hasTrajectory = false,
  hasGroundTruth = false,
}: ResultsHubViewSelectorProps) {
  const availability = getPerturbationAvailability(cellOracleReady, cellOracleStatus);
  const isPerturbationDisabled = availability.kind !== "ready";

  const perturbationUnavailableDetail =
    availability.kind === "running"
      ? "CellOracle is still running. This analysis will become available when it finishes."
      : availability.kind === "failed"
        ? "CellOracle did not finish successfully. Rerun CellOracle to enable perturbation analysis."
        : "Select and run CellOracle for this project to enable perturbation analysis.";

  const views: Array<{
    id: ResultsHubView;
    available: boolean;
    unavailableTitle?: string;
    unavailableDetail?: string;
  }> = [
    { id: "network", available: true },
    { id: "agreement", available: true },
    {
      id: "trajectory",
      available: hasTrajectory,
      unavailableTitle: "Pseudotime data required",
      unavailableDetail:
        "Upload a pseudotime CSV or enable Slingshot estimation when creating the project.",
    },
    {
      id: "benchmark",
      available: hasGroundTruth,
      unavailableTitle: "Reference network required",
      unavailableDetail:
        "Include a ground-truth or reference edge list in the project inputs.",
    },
    {
      id: "perturbation",
      available: !isPerturbationDisabled,
      unavailableTitle: "Perturbation analysis unavailable",
      unavailableDetail: perturbationUnavailableDetail,
    },
  ];

  // On a phone the tabs scroll sideways; keep the open one in sight.
  const scrollerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = scrollerRef.current;
    const tab = scroller?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!scroller || !tab || scroller.scrollWidth <= scroller.clientWidth) return;
    const box = scroller.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    scroller.scrollLeft += rect.left - box.left - (box.width - rect.width) / 2;
  }, [view]);

  // Arrow keys move between tabs, as in any tab list.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const index = tabs.indexOf(event.target as HTMLElement);
    if (index < 0) return;
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].focus();
  };

  return (
    <div className="relative">
      <div
        ref={scrollerRef}
        className="grn-result-tabs flex items-center gap-x-6 max-sm:-mx-5 max-sm:overflow-x-auto max-sm:px-5 max-sm:[mask-image:linear-gradient(to_right,transparent,#000_1.25rem,#000_calc(100%-2.5rem),transparent)] max-sm:[scrollbar-width:none]"
        role="tablist"
        aria-label="Result views"
        onKeyDown={handleKeyDown}
      >
        {views.map((item) => {
          const hintId = `${item.id}-availability-hint`;
          const isActive = view === item.id;
          return (
            <div
              key={item.id}
              role="presentation"
              className={`group relative shrink-0 max-sm:static ${
                item.id === "perturbation"
                  ? "sm:pl-6 sm:before:absolute sm:before:left-0 sm:before:top-0.5 sm:before:h-4 sm:before:w-px sm:before:bg-slate-200"
                  : ""
              }`}
            >
              <button
                id={`results-tab-${item.id}`}
                type="button"
                role="tab"
                tabIndex={isActive ? 0 : -1}
                aria-selected={isActive}
                aria-controls="results-view"
                aria-disabled={!item.available}
                aria-describedby={!item.available ? hintId : undefined}
                onClick={() => {
                  if (item.available) onChange(item.id);
                }}
                onMouseEnter={() => {
                  if (item.available) onPrefetch?.(item.id);
                }}
                onFocus={() => {
                  if (item.available) onPrefetch?.(item.id);
                }}
                className={`relative inline-flex items-center gap-1.5 pb-3 text-sm font-bold transition max-sm:min-h-11 max-sm:pt-2 ${
                  isActive
                    ? "text-brand after:absolute after:inset-x-0 after:-bottom-px after:h-[2.5px] after:rounded-full after:bg-brand max-sm:after:bottom-0"
                    : item.available
                      ? "text-slate-600 hover:text-slate-900"
                      : "cursor-help text-slate-500"
                }`}
              >
                <span>{RESULTS_VIEW_LABELS[item.id]}</span>
                {!item.available ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-xs font-extrabold leading-none text-slate-500"
                  >
                    i
                  </span>
                ) : null}
              </button>
              {!item.available ? (
                <div
                  id={hintId}
                  role="tooltip"
                  className={`pointer-events-none invisible absolute left-0 top-full z-[60] mt-2 w-64 max-w-[calc(100vw-3rem)] translate-y-1 rounded-xl border border-slate-200 bg-white p-3 opacity-0 shadow-[0_16px_38px_rgba(15,23,42,0.14)] transition group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 ${
                    item.id === "perturbation" ? "sm:left-auto sm:right-0 lg:left-0 lg:right-auto" : ""
                  }`}
                >
                  <p className="text-xs font-extrabold text-slate-900">
                    {item.unavailableTitle}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    {item.unavailableDetail}
                  </p>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
