"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";
import { buildLiteratureIndex, LITERATURE_UNAVAILABLE, type LiteraturePayload } from "../_components/network/literature";

/** Known links among this project's genes. Loaded once results exist; a
 * failure only hides the labels and never blocks the network. */
export function useLiteratureLinks(projectId: string | undefined, enabled: boolean) {
  const [state, setState] = useState<{ projectId: string; payload: LiteraturePayload | null } | null>(null);
  useEffect(() => {
    if (!projectId || !enabled) return;
    const controller = new AbortController();
    apiFetch(`${API_BASE}/projects/${projectId}/literature-links`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Literature links are unavailable.");
        const payload: LiteraturePayload = await response.json();
        if (!controller.signal.aborted) setState({ projectId, payload });
      })
      .catch(() => { if (!controller.signal.aborted) setState({ projectId, payload: null }); });
    return () => controller.abort();
  }, [projectId, enabled]);

  const current = state && state.projectId === projectId ? state : null;
  const payload = current?.payload;
  const index = useMemo(() => buildLiteratureIndex(payload), [payload]);
  const notice = !current || index ? null
    : payload && !payload.available ? LITERATURE_UNAVAILABLE[payload.reason] ?? null
    : "Literature check: could not be loaded. Reload the page to try again.";
  return { index, notice };
}
