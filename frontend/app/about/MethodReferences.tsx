"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchActiveAlgorithms, type AlgorithmEntry } from "../algorithms/_lib/catalog";

export default function MethodReferences() {
  const [methods, setMethods] = useState<AlgorithmEntry[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetchActiveAlgorithms(controller.signal)
      .then(entries => setMethods(entries.sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  if (failed) return <p role="alert">Could not load the method references. Reload the page to try again.</p>;
  if (!methods) return <p role="status">Loading method references…</p>;
  return (
    <ul className="divide-y divide-slate-200 border-y border-slate-200 text-sm leading-6">
      {methods.map(method => (
        <li key={method.id} className="grid gap-x-4 py-3.5 sm:grid-cols-[8rem_minmax(0,1fr)]">
          <Link className="font-bold text-ink hover:underline" href={`/algorithms/${encodeURIComponent(method.id)}`}>{method.name}</Link>
          <div>
            <a className="font-medium text-brand hover:underline" href={method.paperUrl} target="_blank" rel="noreferrer">{method.publication} ↗</a>
            <p className="text-dense text-slate-500">{[method.journal, method.year].filter(Boolean).join(" · ")}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
