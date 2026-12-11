"use client";

export type ViewJumpItem = {
  id: string;
  label: string;
};

type ViewJumpBarProps = {
  summary: string;
  items: ViewJumpItem[];
};

export default function ViewJumpBar({ summary, items }: ViewJumpBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 rounded-2xl border border-slate-200/80 bg-white/85 px-4 py-2.5 text-xs">
      <p className="min-w-0 flex-1 basis-72 text-[13px] leading-5 text-slate-600">
        {summary}
      </p>
      {items.length > 1 ? (
        <nav aria-label="Jump to figure" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Figures
          </span>
          {items.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="rounded-full border border-slate-200 bg-[#f7fbff] px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 transition hover:border-[#1b75a6]/35 hover:bg-[#eef6fb] hover:text-[#1b75a6]"
            >
              {item.label}
            </a>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
