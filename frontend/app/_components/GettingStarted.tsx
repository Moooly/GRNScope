import type { ReactNode } from "react";

const STEPS: Array<{ title: string; detail: string; icon: ReactNode }> = [
  {
    title: "Upload your data",
    detail: "A CSV or .h5ad expression matrix. Pseudotime and a reference network are optional.",
    icon: <path d="M12 15V4m0 0 4 4m-4-4-4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />,
  },
  {
    title: "Choose methods",
    detail: "Start with the recommended set, or pick from 13 inference methods.",
    icon: <path d="M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M11 15v4" />,
  },
  {
    title: "Explore the results",
    detail: "Networks, method comparison, trajectories, benchmarks and perturbations.",
    icon: <path d="M6.5 17.5 11 9m2.2.2 4.3 5.3M7.8 18.3l8.4-1.6M5.5 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM12 8.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18.5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
  },
];

/** The three steps of an analysis, shown wherever there are no projects yet. */
export default function GettingStarted({ actions }: { actions?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
      <ol className="grid gap-6 md:grid-cols-3 md:gap-8">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-4 md:block">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {step.icon}
              </svg>
            </span>
            <div className="md:mt-4">
              <h3 className="text-base font-bold text-ink">
                {index + 1}. {step.title}
              </h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      {actions ? (
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-6 max-[375px]:flex-col sm:gap-3">{actions}</div>
      ) : null}
    </div>
  );
}
