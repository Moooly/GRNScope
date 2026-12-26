import type { ResultsHubView } from "./ResultsHubViewSelector";

const labels = {
  map: "Graph",
  agreement: "Agreement",
  robustness: "Robustness",
  expression: "Expression",
  activity: "Regulatory activity",
};
export type PanelName = keyof typeof labels;
export function availablePanels(view: ResultsHubView): PanelName[] {
  if (view === "network") return ["map"];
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
      className="flex flex-wrap items-center gap-1"
    >
      {panels.map((name) => (
        <button
          type="button"
          key={name}
          aria-pressed={current === name}
          onClick={() => open(name)}
          className={
            "min-h-9 rounded-full px-3.5 text-[13px] font-semibold transition-colors max-sm:min-h-11 " +
            (current === name
              ? "bg-brand-soft text-brand-strong"
              : "text-slate-600 hover:bg-slate-100 hover:text-ink")
          }
        >
          {labels[name]}
        </button>
      ))}
    </div>
  );
}
