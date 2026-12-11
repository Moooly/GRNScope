"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { PANEL_INDEX_CLASS } from "./figureTheme";

export function useContainerWidth() {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!node) return;
    setWidth(node.clientWidth);
    observer.current = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.current.observe(node);
  }, []);
  return [width, measure] as const;
}

export function InsightEmptyState({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <div className="rounded-[1.25rem] border border-dashed border-slate-300 bg-slate-50/75 px-6 py-12 text-center">
      <p className="text-base font-bold text-slate-950">{title}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-600">
        {detail}
      </p>
    </div>
  );
}

export function InsightPanel({
  id,
  panelIndex,
  title,
  titleAction,
  description,
  children,
  aside,
}: {
  id?: string;
  panelIndex?: string;
  title: string;
  titleAction?: ReactNode;
  description?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section
      id={id}
      data-reveal={title}
      className="scroll-mt-[calc(var(--grnscope-header-height)+4.25rem)] rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-80">
          <div className="flex items-center gap-2">
            {panelIndex ? (
              <span className={PANEL_INDEX_CLASS} aria-hidden="true">
                {panelIndex}
              </span>
            ) : null}
            <h3 className="text-lg font-extrabold text-slate-950">{title}</h3>
            {titleAction}
          </div>
          {description ? (
            <p className="mt-1 text-sm leading-6 text-slate-600">
              {description}
            </p>
          ) : null}
        </div>
        {aside}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function FormulaBox({
  children,
  className = "mt-3",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`${className} overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center text-slate-900 [&_math]:mx-auto [&_math]:min-w-max [&_math]:text-[1.05rem] sm:[&_math]:text-[1.15rem]`}
    >
      {children}
    </div>
  );
}

export function HelpDialog({
  titleId,
  summaryId,
  title,
  summary,
  closeLabel,
  maxHeight = "min(800px,calc(100vh-4rem))",
  onClose,
  children,
}: {
  titleId: string;
  summaryId?: string;
  title: string;
  summary: string;
  closeLabel: string;
  maxHeight?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/30 px-4 py-8 animate-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
        style={{ maxHeight }}
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white text-slate-900 shadow-2xl animate-modal-panel"
      >
        <header className="flex items-start justify-between gap-5 border-b border-slate-100 px-6 py-5">
          <div>
            <h3
              id={titleId}
              className="text-lg font-extrabold tracking-tight text-slate-950"
            >
              {title}
            </h3>
            <p
              id={summaryId}
              className="mt-1 text-sm leading-5 text-slate-500"
            >
              {summary}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-lg text-slate-500 transition hover:border-[#1b75a6]/35 hover:bg-[#eef6fb] hover:text-[#1b75a6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1b75a6]/30"
            aria-label={closeLabel}
          >
            ×
          </button>
        </header>
        <div className="overflow-y-auto px-6 py-5 text-sm leading-6 text-slate-600">
          {children}
        </div>
      </section>
    </div>,
    document.body,
  );
}
