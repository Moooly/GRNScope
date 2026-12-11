"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MODAL_EXIT_MS } from "../../../_lib/motion";

type AnalysisSetupSectionProps = {
  title?: string;
  subtitle?: string;
  tone?: "complete" | "running" | "issue" | "neutral";
  triggerLabel: string;
  triggerDetail?: string | null;
  progressPercent?: number | null;
  onStopProject?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  footer?: ReactNode;
  children: ReactNode;
};

/**
 * Compact header status pill that opens a right-side slide-over drawer
 * with dataset preprocessing and per-method runtime/status details.
 */
export default function AnalysisSetupSection({
  title = "Analysis details",
  subtitle,
  tone = "neutral",
  triggerLabel,
  triggerDetail,
  progressPercent,
  onStopProject,
  open: controlledOpen,
  onOpenChange,
  footer,
  children,
}: AnalysisSetupSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (onOpenChange) onOpenChange(next);
      else setUncontrolledOpen(next);
    },
    [onOpenChange],
  );

  const requestClose = useCallback(() => {
    if (!isOpen || isClosing) return;
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsClosing(false);
      setOpen(false);
    }, MODAL_EXIT_MS);
  }, [isClosing, isOpen, setOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Don't close the drawer if a higher-layer modal/popover is open above it.
        const openHigherDialog = document.querySelector(
          '[role="dialog"]:not([data-analysis-drawer="true"])',
        );
        if (openHigherDialog) return;
        event.stopPropagation();
        requestClose();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, requestClose]);

  const dotClass =
    tone === "complete"
      ? "bg-emerald-500"
      : tone === "running"
        ? "bg-[#1b75a6]"
        : tone === "issue"
          ? "bg-amber-500"
          : "bg-slate-400";

  const pillClass =
    tone === "issue"
      ? "border-amber-200 bg-amber-50/90 text-amber-900 hover:border-amber-300 hover:bg-amber-50"
      : tone === "running"
        ? "border-[#1b75a6]/25 bg-[#eef6fb]/80 text-[#155f87] hover:border-[#1b75a6]/45 hover:bg-[#eef6fb]"
        : "border-slate-200 bg-white text-slate-700 hover:border-[#1b75a6]/35 hover:bg-[#eef6fb]/50 hover:text-[#155f87]";

  return (
    <>
      <div className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (closeTimerRef.current !== null) {
              window.clearTimeout(closeTimerRef.current);
              closeTimerRef.current = null;
            }
            setIsClosing(false);
            setOpen(true);
          }}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          title="Open analysis details and method runtimes"
          className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/15 ${pillClass}`}
        >
          <span className="relative flex h-2 w-2 shrink-0 items-center justify-center" aria-hidden="true">
            {tone === "running" ? (
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-[#1b75a6]/40" />
            ) : null}
            <span className={`h-2 w-2 rounded-full ${dotClass}`} />
          </span>
          <span className="whitespace-nowrap">{triggerLabel}</span>
          {triggerDetail ? (
            <span className="hidden max-w-[14rem] truncate border-l border-current/15 pl-2 font-medium tabular-nums opacity-75 sm:inline">
              {triggerDetail}
            </span>
          ) : null}
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5 shrink-0 opacity-60"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M6 3.5 10.5 8 6 12.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {tone === "running" && onStopProject ? (
          <button
            type="button"
            onClick={onStopProject}
            aria-label="Stop project"
            title="Stop all running methods"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700"
          >
            <span className="h-2 w-2 rounded-[2px] bg-current" aria-hidden="true" />
            Stop
          </button>
        ) : null}
      </div>

      {isOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className={`fixed inset-0 z-[65] flex justify-end bg-slate-950/25 backdrop-blur-[2px] ${
                isClosing ? "animate-modal-overlay-out" : "animate-modal-overlay"
              }`}
              onClick={requestClose}
              role="presentation"
            >
              <aside
                ref={drawerRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                data-analysis-drawer="true"
                onClick={(event) => event.stopPropagation()}
                className={`flex h-full w-full max-w-[480px] flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl shadow-slate-900/15 ${
                  isClosing ? "animate-slide-out-right" : "animate-slide-in-right"
                }`}
              >
                <header className="relative flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                      <h2
                        id={titleId}
                        className="text-base font-bold tracking-tight text-slate-950"
                      >
                        {title}
                      </h2>
                    </div>
                    {subtitle ? (
                      <p className="mt-0.5 text-xs font-medium text-slate-500">
                        {subtitle}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {tone === "running" && onStopProject ? (
                      <button
                        type="button"
                        onClick={onStopProject}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                      >
                        Stop all
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={requestClose}
                      aria-label="Close analysis details"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-base text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                    >
                      ×
                    </button>
                  </div>

                  {tone === "running" && typeof progressPercent === "number" ? (
                    <div
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#e7f0f5]"
                      role="progressbar"
                      aria-label="Overall analysis progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPercent}
                    >
                      <div
                        className="h-full bg-[#1b75a6] transition-[width] duration-500 ease-out"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  ) : null}
                </header>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                  {children}
                </div>

                {footer ? (
                  <footer className="shrink-0 border-t border-slate-100 bg-slate-50/75 px-5 py-3 text-[11.5px] font-medium text-slate-500">
                    {footer}
                  </footer>
                ) : null}
              </aside>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
