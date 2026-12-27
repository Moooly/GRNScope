"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";
import type { GroupReport } from "../_lib/groupComparison";

/** The group report, read again whenever another method finishes. */
export function useGroupComparison(projectId: string | undefined, enabled: boolean, version: string) {
  const [state, setState] = useState<{ projectId: string; version: string; report: GroupReport | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = state?.projectId === projectId && state?.version === version ? state : null;
  const loaded = current !== null;
  useEffect(() => {
    if (!projectId || !enabled || loaded) return;
    const controller = new AbortController();
    apiFetch(`${API_BASE}/projects/${projectId}/group-comparison`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("The differential network analysis is unavailable.");
        const report: GroupReport = await response.json();
        if (!controller.signal.aborted) setState({ projectId, version, report, failed: false });
      })
      .catch(() => {
        // A report for a previous run cannot be included in a new export.
        if (!controller.signal.aborted) setState({ projectId, version, report: null, failed: true });
      });
    return () => controller.abort();
  }, [projectId, enabled, version, attempt, loaded]);
  return {
    report: current?.report ?? null,
    failed: Boolean(current?.failed && !current.report),
    loading: enabled && !current,
    retry: useCallback(() => { setState(null); setAttempt(n => n + 1); }, []),
  };
}
