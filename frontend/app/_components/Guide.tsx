import type { ReactNode } from "react";
import GuideNav from "./GuideNav";

export const link = "font-semibold text-brand underline decoration-brand/30 underline-offset-4 hover:decoration-brand";

type Chapter = { id: string; title: string; content: ReactNode };

export default function Guide({ title, intro, actions, chapters }: { title: string; intro: string; actions?: ReactNode; chapters: Chapter[] }) {
  return (
    <main className="flex-1 bg-white">
      <div className="site-width grid items-start gap-x-10 pb-20 md:grid-cols-[13rem_minmax(0,1fr)] md:pt-11 lg:gap-x-20">
        <GuideNav items={chapters.map(({ id, title }) => ({ id, title }))} />
        <article className="min-w-0 max-w-[47rem] pt-7 md:pt-0">
          <h1 className="text-3xl font-bold tracking-[-.035em] text-ink sm:text-4xl">{title}</h1>
          <p className="mt-3 max-w-[42rem] text-base leading-7 text-slate-600 sm:text-lg">{intro}</p>
          {actions}
          {chapters.map(({ id, title, content }, index) => (
            <section id={id} key={id} aria-labelledby={id + "-title"}
              className={`scroll-mt-16 pt-8 md:scroll-mt-1 ${index ? "mt-9 border-t border-slate-200" : ""}`}>
              <h2 id={id + "-title"} className="mb-4 text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>
              <div className="space-y-4 text-[15px] leading-7 text-slate-700 [&_strong]:font-semibold [&_strong]:text-ink">{content}</div>
            </section>
          ))}
        </article>
      </div>
    </main>
  );
}

export function Definitions({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200 text-sm leading-6">
      {rows.map(([label, text]) => (
        <div key={label} className="grid gap-x-5 gap-y-1 px-4 py-3 sm:grid-cols-[9rem_1fr]">
          <dt className="font-semibold text-ink">{label}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{text}</dd>
        </div>
      ))}
    </dl>
  );
}
