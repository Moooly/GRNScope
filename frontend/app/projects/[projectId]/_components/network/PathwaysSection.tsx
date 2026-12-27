"use client";

import { useEffect, useState } from "react";
import { API_BASE } from "../../../../_lib/apiConfig";
import { apiFetch } from "../../../../_lib/clientIdentity";
import { PATHWAY_SOURCE_NAMES, pathwayUrl, type PathwayResult, type PathwayUnavailable } from "../../_lib/pathways";

const FIRST = 4;

/** Which pathways the displayed targets of one regulator point to. */
export default function PathwaysSection({ projectId, regulator, targets, onHover }: {
  projectId: string;
  regulator: string;
  targets: string[];
  /** Shows the edges to these genes in the figure. */
  onHover: (genes: string[] | null) => void;
}) {
  const body = JSON.stringify({ regulator, genes: [...targets].sort() });
  const [state, setState] = useState<{ body: string; result: PathwayResult | PathwayUnavailable | null } | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    // The evidence slider changes the targets many times a second.
    const timer = setTimeout(() => {
      apiFetch(`${API_BASE}/projects/${projectId}/pathways`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
      })
        .then(async response => {
          if (!response.ok) throw new Error("Pathways are unavailable.");
          const result = await response.json();
          if (!controller.signal.aborted) setState({ body, result });
        })
        .catch(() => { if (!controller.signal.aborted) setState({ body, result: null }); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [projectId, body]);

  // Small projects cannot have this, and Help says so. A failure hides it too.
  const result = state?.result;
  if (!result?.available) return null;
  const { pathways } = result;
  if (!pathways.length) return <p className="tp-empty" title={`${result.listed} targets compared with ${result.background} analyzed genes`}>No pathway stands out among its targets.</p>;
  return <section className="tp-section" aria-busy={state?.body !== body}>
    <h4>Pathways of its targets</h4>
    <div className="tp-paths">
        {(all ? pathways : pathways.slice(0, FIRST)).map(pathway => <details key={pathway.id} onMouseEnter={() => onHover(pathway.genes)} onMouseLeave={() => onHover(null)}>
          <summary><span>{pathway.name}</span><b title={`${pathway.genes.length} of the ${pathway.size} analyzed genes in this pathway are targets`}>{pathway.genes.length} of {pathway.size}</b></summary>
          <div>
            <p><em>{pathway.genes.join(", ")}</em></p>
            {pathway.similar.length > 0 && <p>Nearly the same genes: {pathway.similar.slice(0, 3).join("; ")}{pathway.similar.length > 3 ? `; and ${pathway.similar.length - 3} more` : ""}.</p>}
            <p>Adjusted p = {pathway.q_value.toPrecision(2)} · <a href={pathwayUrl(pathway)} target="_blank" rel="noreferrer">{PATHWAY_SOURCE_NAMES[pathway.source]}</a></p>
          </div>
        </details>)}
        {pathways.length > FIRST && <button type="button" className="tp-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${pathways.length}`}</button>}
    </div>
  </section>;
}
