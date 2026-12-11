import { formatFileNameForDisplay } from "../../_components/FileNameDisplay";
import type { ReactNode } from "react";

type ProjectHeaderProps = {
  projectName: string;
  projectId?: string | null;
  share?: ReactNode;
  projectDescription?: string;
  dataSummary?: string | null;
  onClickDataSummary?: () => void;
  actions?: ReactNode;
  progressPercent?: number | null;
  alertBanner?: ReactNode;
  overallStatus?: string | null;
  projectContext?: ReactNode;
  viewSelector?: ReactNode;
  projectActions?: ReactNode;
};

export default function ProjectHeader({
  projectName,
  projectId,
  share,
  projectDescription,
  dataSummary,
  onClickDataSummary,
  actions,
  progressPercent,
  alertBanner,
  overallStatus,
  projectContext,
  viewSelector,
  projectActions,
}: ProjectHeaderProps) {
  void overallStatus;
  const displayProjectName = formatFileNameForDisplay(projectName, 44);

  return (
    <header className="relative">
      <div className="grn-enter relative z-[55] flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="min-w-0 max-w-full text-2xl font-bold tracking-[-0.025em] text-slate-950 sm:text-[1.75rem] sm:leading-tight"
              title={projectName}
            >
              <span className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap">
                {displayProjectName}
              </span>
            </h1>

            {projectId ? (
              <span
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500"
                title={`Project ID: ${projectId}`}
              >
                <span className="uppercase tracking-[0.12em] text-slate-400">ID</span>
                <span className="min-w-0 select-all overflow-hidden text-ellipsis whitespace-nowrap font-mono text-slate-700">
                  {projectId}
                </span>
              </span>
            ) : null}

            {share}
          </div>

          {dataSummary ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
              <span>{dataSummary}</span>
              {onClickDataSummary ? (
                <button
                  type="button"
                  onClick={onClickDataSummary}
                  className="font-semibold text-[#1b75a6] transition hover:underline"
                >
                  Details
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>

      {projectDescription ? (
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
          {projectDescription}
        </p>
      ) : null}

      {alertBanner ? <div className="mt-3">{alertBanner}</div> : null}

      {typeof progressPercent === "number" ? (
        <div
          className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-slate-200/80"
          role="progressbar"
          aria-label="Overall analysis progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
        >
          <div
            className="h-full rounded-full bg-[#1b75a6] transition-[width] duration-500 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      ) : null}

      {projectContext ? <div className="grn-enter grn-enter-2">{projectContext}</div> : null}

      {viewSelector || projectActions ? (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          {viewSelector ? <div>{viewSelector}</div> : null}
          {projectActions ? <div className="pb-2">{projectActions}</div> : null}
        </div>
      ) : null}
    </header>
  );
}
