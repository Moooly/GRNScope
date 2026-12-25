"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";
import type { GroupReport } from "../_lib/groupComparison";

/** The group report, read again whenever another method finishes. */
export function useGroupComparison(projectId: string | undefined, enabled: boolean, version: string) {
  const [state, setState] = useState<{ projectId: string; report: GroupReport | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!projectId || !enabled) return;
    const controller = new AbortController();
    apiFetch(`${API_BASE}/projects/${projectId}/group-comparison`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("The differential network analysis is unavailable.");
        const report: GroupReport = await response.json();
        if (!controller.signal.aborted) setState({ projectId, report, failed: false });
      })
      .catch(() => {
        // Keep the last good report if only a refresh failed.
        if (!controller.signal.aborted) setState(current => ({
          projectId, report: current?.projectId === projectId ? current.report : null, failed: true,
        }));
      });
    return () => controller.abort();
  }, [projectId, enabled, version, attempt]);
  const current = state?.projectId === projectId ? state : null;
  return {
    report: current?.report ?? null,
    failed: Boolean(current?.failed && !current.report),
    loading: enabled && !current,
    retry: useCallback(() => { setState(null); setAttempt(n => n + 1); }, []),
  };
}
