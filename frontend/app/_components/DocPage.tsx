import type { ReactNode } from "react";
import { DocumentNavigation } from "./ProjectAccessPreferences";

/** Plain reading page: Help, About and Privacy. */
export default function DocPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <main className="min-h-[calc(100vh-var(--grnscope-header-height))] bg-canvas text-slate-700">
      <div className="mx-auto max-w-3xl px-4 pb-20 pt-4 leading-7 sm:px-6 lg:pt-6">
        <DocumentNavigation />
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">{title}</h1>
        {intro ? <p className="mt-4 text-base leading-8">{intro}</p> : null}
        {children}
      </div>
    </main>
  );
}

export function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-3 space-y-4">
      <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>
      {children}
    </section>
  );
}

export function DocTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0}>
      <table className="w-full text-left text-sm leading-6 max-sm:block">
        <thead className="grn-table-header max-sm:sr-only">
          <tr>{head.map((cell) => <th key={cell} scope="col" className="px-4 py-3 font-semibold">{cell}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-200 max-sm:block">
          {rows.map((row, index) => (
            <tr key={index} className="align-top max-sm:block max-sm:space-y-2 max-sm:p-4">
              {row.map((cell, column) => (
                <td key={column} className={`max-sm:block sm:px-4 sm:py-3 ${column === 0 ? "font-semibold text-ink max-sm:text-base" : ""}`}>
                  {column > 0 && <span aria-hidden="true" className="block text-xs font-semibold text-slate-500 sm:hidden">{head[column]}</span>}
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const docLink = "font-semibold text-brand underline-offset-4 hover:underline";
