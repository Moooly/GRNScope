import type { ReactNode } from "react";

export const statusLink = "font-semibold text-brand underline-offset-4 hover:underline";

export default function StatusPage({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <main className="min-h-[calc(100vh-var(--grnscope-header-height))] bg-canvas text-slate-700">
      <div className="mx-auto max-w-3xl px-4 py-16 leading-7 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">{title}</h1>
        <p className="mt-4 text-base leading-8">{intro}</p>
        {children}
      </div>
    </main>
  );
}
