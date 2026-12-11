"use client";

import { useEffect, useState } from "react";
import { DocTable } from "../_components/DocPage";
import { fetchActiveAlgorithms, type AlgorithmEntry } from "../algorithms/_lib/catalog";

/** Every method with its own publication, straight from the catalog. */
export default function MethodReferences() {
  const [methods, setMethods] = useState<AlgorithmEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchActiveAlgorithms(controller.signal)
      .then(setMethods)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  if (failed) return <p role="alert">The list of methods could not be loaded. Please reload the page.</p>;
  if (!methods) return <p role="status" className="text-slate-500">Loading methods…</p>;
  return (
    <DocTable
      head={["Method", "Publication"]}
      rows={methods.map((method) => [
        method.name,
        <a key={method.id} href={method.paperUrl} target="_blank" rel="noreferrer" className="text-[#1b75a6] underline-offset-4 hover:underline">
          {method.publication}{/^\d{4}$/.test(method.year) ? ` (${method.journal}, ${method.year})` : ""}
        </a>,
      ])}
    />
  );
}
