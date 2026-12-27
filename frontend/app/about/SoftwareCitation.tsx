"use client";

import { useSyncExternalStore, useRef, useState } from "react";

const subscribe = () => () => {};
const browserAccess = () => `${window.location.origin}/ (accessed ${new Date().toLocaleDateString("en-GB", { dateStyle: "long" })}).`;

export default function SoftwareCitation({ version }: { version: string }) {
  const access = useSyncExternalStore(subscribe, browserAccess, () => "");
  const citation = `GRNScope. Gene regulatory network analysis for single-cell RNA sequencing (version ${version}). ${access}`;
  const [label, setLabel] = useState("Copy citation");
  const text = useRef<HTMLParagraphElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(citation);
      setLabel("Copied");
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setLabel("Select and copy the text");
    }
  }

  return (
    <div className="rounded-2xl border border-brand-line bg-brand-tint px-5 py-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-brand-strong">Software · v{version}</span>
        <button type="button" className="rounded-lg border border-brand-line bg-white px-3 py-1.5 text-dense font-bold text-brand hover:border-brand" aria-live="polite" onClick={copy} disabled={!access}>{label}</button>
      </div>
      <p ref={text} className="select-all break-words text-base leading-7 text-ink">{citation}</p>
    </div>
  );
}
