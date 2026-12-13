"use client";

import { useEffect, useState } from "react";

export default function GuideNav({ items }: { items: { id: string; title: string }[] }) {
  const [active, setActive] = useState(items[0].id);
  useEffect(() => {
    const chapters = items.map(item => document.getElementById(item.id));
    function update() {
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const current = chapters.filter(node => node && node.getBoundingClientRect().top <= 160).pop();
      setActive(atEnd ? items[items.length - 1].id : current?.id ?? items[0].id);
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [items]);
  return (
    <nav aria-label="On this page" className="sticky top-[65px] z-10 -mx-4 border-b border-slate-200 bg-white px-4 py-2 md:top-24 md:mx-0 md:border-0 md:bg-transparent md:p-0">
      <span className="mb-4 hidden pl-3 text-xs font-bold uppercase tracking-[.13em] text-slate-500 md:block">On this page</span>
      <select aria-label="Jump to section" className="w-full rounded-lg border border-slate-200 bg-canvas px-3 py-2 text-sm font-semibold text-ink md:hidden"
        value={active} onChange={event => { window.location.hash = event.target.value; }}>
        {items.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
      </select>
      <div className="hidden space-y-1 md:block">
        {items.map(({ id, title }) => (
          <a key={id} href={`#${id}`} aria-current={id === active ? "location" : undefined}
            className="block rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 aria-[current]:bg-brand-soft aria-[current]:text-brand-strong">
            {title}
          </a>
        ))}
        <div className="mx-3 mt-6 border-t border-slate-200 pt-5 text-dense text-slate-500">
          Need assistance?
          <button type="button" onClick={() => window.dispatchEvent(new Event("grnscope:open-contact"))} className="mt-1 block font-semibold text-brand hover:underline">Contact us →</button>
        </div>
      </div>
    </nav>
  );
}
