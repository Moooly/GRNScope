import type { ResultsHubView } from "./ResultsHubViewSelector";

const labels = {
  map: "Graph",
  explorer: "Gene explorer",
  architecture: "Architecture",
  agreement: "Agreement",
  robustness: "Robustness",
  expression: "Expression",
  activity: "Regulatory activity",
};
export type PanelName = keyof typeof labels;
export function availablePanels(view: ResultsHubView, hasTrajectory: boolean): PanelName[] {
  if (view === "network")
    return hasTrajectory
      ? ["map", "explorer", "architecture"]
      : ["map", "explorer", "architecture", "activity"];
  if (view === "agreement") return ["agreement", "robustness"];
  if (view === "trajectory") return ["expression", "activity"];
  return [];
}
export default function AnalysisNavigation({
  panels,
  current,
  open,
}: {
  panels: PanelName[];
  current: PanelName;
  open: (value: PanelName) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Analysis views"
      className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-fit"
    >
      {panels.map((name) => (
        <button
          type="button"
          key={name}
          aria-pressed={current === name}
          onClick={() => open(name)}
          className={
            "min-h-9 flex-auto rounded-lg px-3 text-[13px] font-semibold transition-colors max-sm:min-h-11 sm:px-4 " +
            (current === name
              ? "bg-white text-brand-strong shadow-sm ring-1 ring-slate-200"
              : "text-slate-600 hover:bg-white/70 hover:text-ink")
          }
        >
          {labels[name]}
        </button>
      ))}
    </div>
  );
}
