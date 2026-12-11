"use client";

import type { ReactNode } from "react";

export type ViewJumpItem = {
  id: string;
  label: string;
  badge?: string;
};

type ViewJumpBarProps = {
  /** Optional concise context metadata shown on the sub-bar (e.g. benchmark universe). */
  meta?: ReactNode;
  /** Optional legacy summary text (only rendered if neither items nor meta are shown). */
  summary?: string;
  items: ViewJumpItem[];
  /** Optional tab-wide shared controls aligned cleanly to the right. */
  controls?: ReactNode;
};

/**
 * Clean, borderless sub-navigation bar that sits directly under the 5-tab bar.
 * Keeps figure jump links lightweight while holding tab-level shared controls
 * (such as Lineage or Top-K) without extra boxed banners.
 */
export default function ViewJumpBar({
  meta,
  summary,
  items,
  controls,
}: ViewJumpBarProps) {
  const hasLeft = items.length > 0 || Boolean(meta) || Boolean(summary);
  if (!hasLeft && !controls) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-b border-slate-200/75 pb-3 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        {items.length > 0 ? (
          <nav
            aria-label="Jump to figure"
            className="flex flex-wrap items-center gap-x-1 gap-y-1"
          >
            {items.map((item, index) => (
              <span key={item.id} className="inline-flex items-center">
                {index > 0 ? (
                  <span
                    className="mx-1.5 text-slate-300 select-none"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                ) : null}
                <a
                  href={`#${item.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-[#eef6fb] hover:text-[#1b75a6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1b75a6]/30"
                >
                  {item.badge ? (
                    <span className="text-[10.5px] font-bold text-slate-400">
                      {item.badge}
                    </span>
                  ) : null}
                  <span>{item.label}</span>
                </a>
              </span>
            ))}
          </nav>
        ) : null}
        {meta ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
            {items.length > 0 ? (
              <span className="hidden h-3.5 w-px bg-slate-200 md:inline-block" aria-hidden="true" />
            ) : null}
            {meta}
          </div>
        ) : !items.length && summary ? (
          <p className="text-[12.5px] leading-5 text-slate-500">{summary}</p>
        ) : null}
      </div>

      {controls ? (
        <div className="flex flex-wrap items-center gap-2">{controls}</div>
      ) : null}
    </div>
  );
}
