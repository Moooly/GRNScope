"use client";

import { useEffect, useRef, useState } from "react";
import { useEscapeKey } from "../../../_lib/useEscapeKey";
import { GROUP_COLORS } from "../../_lib/groupColors";

/** What a two-dataset project shows: either dataset’s results, or the
 * difference between them. */
export type DataChoice = "a" | "b" | "differential";

export type DatasetMenuItem = {
  choice: DataChoice;
  label: string;
  about?: string;
  current: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

function Mark({ choice }: { choice: DataChoice }) {
  const dot = "size-2.5 shrink-0 rounded-full";
  if (choice === "differential") return (
    <span aria-hidden="true" className="inline-flex shrink-0">
      <span className={dot} style={{ backgroundColor: GROUP_COLORS.a }} />
      <span className={`${dot} -ml-1 ring-2 ring-white`} style={{ backgroundColor: GROUP_COLORS.b }} />
    </span>
  );
  return <span aria-hidden="true" className={dot} style={{ backgroundColor: GROUP_COLORS[choice] }} />;
}

/** The project name, and a menu: dataset one, dataset two, or their difference. */
export default function DatasetMenu({ name, items }: { name: string; items: DatasetMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  useEscapeKey(open, close);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  const current = items.find(item => item.current);

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">
      <h1 className="min-w-0 text-xl font-bold tracking-tight text-ink wrap-anywhere max-sm:basis-full sm:text-2xl sm:leading-tight">{name}</h1>
      <div ref={root} className="relative min-w-0 max-w-full">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="dataset-menu"
        onClick={() => setOpen(value => !value)}
        className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border border-slate-200 bg-white pl-3.5 pr-2.5 text-sm font-bold text-slate-800 transition-colors hover:border-brand/40 hover:text-brand aria-expanded:border-brand/40 max-sm:min-h-11"
      >
        <span className="sr-only">Showing </span>
        {current ? <><Mark choice={current.choice} /><span className="max-w-56 truncate" title={current.label}>{current.label}</span></> : "Choose results"}
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <nav
        id="dataset-menu"
        aria-label="Datasets"
        hidden={!open}
        className="absolute left-0 top-[calc(100%+0.4rem)] z-50 w-64 max-w-[calc(100vw-2.5rem)] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/15"
      >
        {items.map(item => (
          <button
            key={item.choice}
            type="button"
            disabled={item.disabled}
            aria-current={item.current ? "true" : undefined}
            className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors enabled:hover:bg-brand-tint"
            onClick={() => {
              close();
              if (!item.current) item.onSelect();
            }}
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex w-4 shrink-0 justify-center"><Mark choice={item.choice} /></span>
              <span className="min-w-0">
                <span className={`block truncate text-sm font-bold ${item.current ? "text-brand-strong" : item.disabled ? "text-slate-500" : "text-slate-900"}`}>{item.label}</span>
                {item.about ? <span className="mt-0.5 block truncate text-xs leading-5 text-slate-500">{item.about}</span> : null}
              </span>
            </span>
            {item.current ? (
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="h-4 w-4 shrink-0 text-brand">
                <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : null}
          </button>
        ))}
      </nav>
      </div>
    </div>
  );
}
