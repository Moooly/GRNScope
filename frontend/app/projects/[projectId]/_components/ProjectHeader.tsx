import { formatFileNameForDisplay } from "../../_lib/formatFileName";
import type { ReactNode } from "react";

type ProjectHeaderProps = {
  projectName: string;
  /** Replaces the plain heading; it must contain the page's h1. */
  title?: ReactNode;
  projectId?: string | null;
  share?: ReactNode;
  projectDescription?: string;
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
  title,
  projectId,
  share,
  projectDescription,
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
        <div className="min-w-0 flex-[1_1_15rem]">
          <div className="flex flex-wrap items-center gap-2.5">
            {title ?? (
              <h1
                className="min-w-0 max-w-full text-xl font-bold tracking-tight text-ink sm:text-2xl sm:leading-tight"
                title={projectName}
              >
                <span className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap">
                  {displayProjectName}
                </span>
              </h1>
            )}

            {projectId ? (
              <span
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white/85 px-2.5 py-0.5 text-xs font-semibold text-slate-500"
                title={`Project ID: ${projectId}`}
              >
                <span className="uppercase tracking-widest text-slate-500">ID</span>
                <span className="min-w-0 select-all overflow-hidden text-ellipsis whitespace-nowrap font-mono text-slate-700">
                  {projectId}
                </span>
              </span>
            ) : null}

            {share}
          </div>
        </div>

        {actions ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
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
            className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out"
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
