import type { ReactNode } from "react";
import { DocumentNavigation } from "./ProjectAccessPreferences";

/** Plain reading page: Help, About and Privacy. */
export default function DocPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <main className="min-h-[calc(100vh-var(--grnscope-header-height))] bg-[#f7fbff] text-slate-700">
      <div className="mx-auto max-w-3xl px-6 pb-20 pt-4 leading-7 lg:pt-6">
        <DocumentNavigation />
        <h1 className="text-4xl font-bold tracking-tight text-slate-950">{title}</h1>
        {intro ? <p className="mt-4 text-[1.05rem] leading-8">{intro}</p> : null}
        {children}
      </div>
    </main>
  );
}

export function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-12 scroll-mt-[calc(var(--grnscope-header-height)+1.5rem)] space-y-4">
      <h2 className="text-2xl font-bold tracking-tight text-slate-950">{title}</h2>
      {children}
    </section>
  );
}

export function DocTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0}>
      <table className="w-full min-w-[34rem] text-left text-sm leading-6">
        <thead className="border-b border-slate-200 text-xs text-slate-500">
          <tr>{head.map((cell) => <th key={cell} scope="col" className="px-4 py-3 font-semibold">{cell}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              {row.map((cell, column) => (
                <td key={column} className={`px-4 py-3 ${column === 0 ? "font-semibold text-slate-900" : ""}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const docLink = "font-semibold text-[#1b75a6] underline-offset-4 hover:underline";
