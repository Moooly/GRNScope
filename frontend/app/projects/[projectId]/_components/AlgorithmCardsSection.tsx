"use client";

import type { MouseEvent } from "react";
import { formatAlgorithmRuntime, runtimeLabel, runtimeTitle } from "../_lib/runtime";
import { RESULT_SECTION_HEADING_CLASS } from "./sectionStyles";

type AlgorithmTask = {
  algorithm_id: string;
  status: string;
  elapsed_seconds?: number | null;
  error_message?: string | null;
  error_type?: string | null;
  progress_percent?: number | null;
  progress_label?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  latest_attempt_status?: string | null;
  latest_attempt_error_message?: string | null;
};

type AlgorithmMeta = {
  name?: string;
};

type AlgorithmErrorTask = {
  algorithmId: string;
  errorMessage: string;
  errorType?: string | null;
};

type AlgorithmCardsSectionProps = {
  tasks: AlgorithmTask[];
  algorithmMetaMap: Map<string, AlgorithmMeta>;
  onOpenAlgorithmError: (task: AlgorithmErrorTask, anchorElement: HTMLElement) => void;
  readOnly?: boolean;
  onStopAlgorithm: (task: { algorithmId: string; algorithmName: string }) => void;
  onRerunAlgorithm: (task: { algorithmId: string; algorithmName: string }) => void;
  compact?: boolean;
};

export default function AlgorithmCardsSection({
  tasks,
  algorithmMetaMap,
  onOpenAlgorithmError,
  readOnly = false,
  onStopAlgorithm,
  onRerunAlgorithm,
  compact = false,
}: AlgorithmCardsSectionProps) {
  if (tasks.length === 0) return null;

  const nameOf = (task: AlgorithmTask) =>
    algorithmMetaMap.get(task.algorithm_id)?.name ?? task.algorithm_id;

  const sortTasks = (items: AlgorithmTask[]) => {
    const copy = [...items];
    copy.sort((a, b) => {
      const aSec = typeof a.elapsed_seconds === "number" ? a.elapsed_seconds : -1;
      const bSec = typeof b.elapsed_seconds === "number" ? b.elapsed_seconds : -1;
      if (bSec !== aSec) return bSec - aSec;
      return nameOf(a).localeCompare(nameOf(b));
    });
    return copy;
  };

  const hasWarning = (task: AlgorithmTask) =>
    task.status === "Completed" && task.latest_attempt_status === "Failed";
  const issues = sortTasks(tasks.filter((task) => task.status === "Failed" || hasWarning(task)));
  const remaining = sortTasks(
    tasks.filter((task) => task.status !== "Failed" && task.status !== "Completed"),
  );
  const completed = sortTasks(
    tasks.filter((task) => task.status === "Completed" && !hasWarning(task)),
  );

  // Log-scale runtime bars so 7s vs 33m vs 20h are all clearly legible side by side.
  const maxLogRuntime = completed.reduce((best, task) => {
    const sec = typeof task.elapsed_seconds === "number" && task.elapsed_seconds > 0 ? task.elapsed_seconds : 0;
    return Math.max(best, Math.log10(sec + 1));
  }, 0);

  function runtimeBarPercent(seconds?: number | null): number {
    if (typeof seconds !== "number" || seconds <= 0 || maxLogRuntime <= 0) return 0;
    return Math.max(6, Math.min(100, Math.round((Math.log10(seconds + 1) / maxLogRuntime) * 100)));
  }

  function renderIssueTask(task: AlgorithmTask) {
    const name = nameOf(task);
    const warning = hasWarning(task);
    const failed = task.status === "Failed";
    const actionTask = { algorithmId: task.algorithm_id, algorithmName: name };
    const elapsed =
      task.status === "Completed" || (failed && task.elapsed_seconds != null)
        ? formatAlgorithmRuntime(task.elapsed_seconds)
        : runtimeLabel(task.status, task.elapsed_seconds, task.progress_label);
    const message = warning ? task.latest_attempt_error_message : task.error_message;
    const showDetails = (event: MouseEvent<HTMLButtonElement>) =>
      onOpenAlgorithmError(
        {
          algorithmId: task.algorithm_id,
          errorType: warning ? "rerun" : task.error_type,
          errorMessage:
            message?.replace(/\/Users\/[^ ]+/g, "server log file") ||
            (task.error_type === "matrix_validation"
              ? "GRNScope found a problem in the uploaded matrix while preparing the project."
              : "This algorithm failed. The server did not return a detailed message."),
        },
        event.currentTarget,
      );

    return (
      <li
        key={task.algorithm_id}
        className={`rounded-xl border px-3.5 py-2.5 ${
          warning
            ? "border-amber-200 bg-amber-50/70"
            : "border-rose-200 bg-rose-50/70"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${warning ? "bg-amber-500" : "bg-rose-500"}`}
              aria-hidden="true"
            />
            <span className="truncate text-sm font-semibold text-slate-900">{name}</span>
          </div>
          <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500">
            {elapsed}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 pl-4">
          <span className={`text-xs font-medium ${warning ? "text-amber-800" : "text-rose-700"}`}>
            {warning ? "Last attempt failed · previous result kept" : "Failed"}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={showDetails}
              className="text-xs font-semibold text-slate-600 transition hover:text-[#1b75a6] hover:underline"
            >
              {warning ? "Warning details" : "Error details"}
            </button>
            {!readOnly ? (
              <button
                type="button"
                onClick={() => onRerunAlgorithm(actionTask)}
                className="text-xs font-semibold text-[#1b75a6] transition hover:underline"
              >
                Retry
              </button>
            ) : null}
          </div>
        </div>
      </li>
    );
  }

  function renderRowTask(task: AlgorithmTask) {
    const name = nameOf(task);
    const canStop = task.status === "Running" || task.status === "Queued";
    const isCompleted = task.status === "Completed";
    const actionTask = { algorithmId: task.algorithm_id, algorithmName: name };
    const elapsed = isCompleted
      ? formatAlgorithmRuntime(task.elapsed_seconds)
      : runtimeLabel(task.status, task.elapsed_seconds, task.progress_label);
    const barPct = isCompleted ? runtimeBarPercent(task.elapsed_seconds) : 0;

    return (
      <li
        key={task.algorithm_id}
        className="flex items-center gap-2.5 px-3 py-[7px] text-[13px]"
      >
        {isCompleted ? (
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
        ) : (
          <StatusGlyph
            status={task.status}
            onClick={
              readOnly
                ? undefined
                : canStop
                  ? () => onStopAlgorithm(actionTask)
                  : task.status === "Stopped"
                    ? () => onRerunAlgorithm(actionTask)
                    : undefined
            }
          />
        )}

        <span className="min-w-0 flex-1 truncate font-medium text-slate-800" title={name}>
          {name}
        </span>

        {isCompleted && barPct > 0 ? (
          <div
            className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-slate-100 sm:block"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-[#1b75a6]/45 transition-all"
              style={{ width: `${barPct}%` }}
            />
          </div>
        ) : null}

        <span
          className="w-16 shrink-0 text-right text-xs font-medium tabular-nums text-slate-500"
          title={runtimeTitle({
            status: task.status,
            elapsedSeconds: task.elapsed_seconds,
            progressLabel: task.progress_label,
            startedAt: task.started_at,
            completedAt: task.completed_at,
          })}
        >
          {elapsed}
        </span>
      </li>
    );
  }

  return (
    <section className="text-slate-900">
      <div className="flex items-center justify-between gap-3">
        <h3 className={compact ? "text-xs font-bold uppercase tracking-[0.14em] text-slate-400" : RESULT_SECTION_HEADING_CLASS}>
          Algorithms &amp; runtime ({completed.length}/{tasks.length})
        </h3>
        {maxLogRuntime > 0 ? (
          <span className="text-[10.5px] font-medium text-slate-400">
            Bars: log scale
          </span>
        ) : null}
      </div>

      {issues.length > 0 ? (
        <ul className="mt-2.5 space-y-2">{issues.map(renderIssueTask)}</ul>
      ) : null}

      {remaining.length > 0 ? (
        <ul className="mt-2.5 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
          {remaining.map(renderRowTask)}
        </ul>
      ) : null}

      {completed.length > 0 ? (
        <ul className="mt-2.5 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
          {completed.map(renderRowTask)}
        </ul>
      ) : null}
    </section>
  );
}

function StatusGlyph({
  status,
  onClick,
}: {
  status: string;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  if (status === "Stopped") {
    return (
      <button
        type="button"
        aria-label="Run algorithm again"
        title="Run again"
        onClick={onClick}
        disabled={!onClick}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-[#eef6fb] hover:text-[#1b75a6] disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-slate-400"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.35-3.42" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M13 3.2v2.7h-2.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  }
  const active = status === "Running";
  const glyph = (
    <span className="relative flex h-3.5 w-3.5 items-center justify-center" aria-hidden="true">
      {active && <span className="absolute h-3 w-3 animate-ping rounded-full bg-[#1b75a6]/25" />}
      <span className={`h-2 w-2 rounded-full ${active ? "bg-[#1b75a6]" : "bg-slate-300"}`} />
    </span>
  );
  if (!onClick) return glyph;
  return (
    <button
      type="button"
      aria-label={active ? "Stop running algorithm" : "Cancel queued algorithm"}
      title={active ? "Stop" : "Cancel"}
      onClick={onClick}
      className="group inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition hover:bg-amber-100"
    >
      <span className="group-hover:hidden">{glyph}</span>
      <span className="hidden h-2 w-2 rounded-[2px] bg-amber-700 group-hover:block" aria-hidden="true" />
    </button>
  );
}
