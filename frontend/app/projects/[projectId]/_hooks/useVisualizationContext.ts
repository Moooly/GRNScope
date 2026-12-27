"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";
import type { VisualizationContext } from "../_components/ResultsInsightsSection";
import type { MetadataManifest, ProjectManifest } from "../_lib/types";

export function useVisualizationContext(
  projectId: string | undefined,
  /** The open dataset, in a project that has two. */
  group: "a" | "b" | null,
  project: ProjectManifest | null,
  metadata: MetadataManifest | null,
  genes: string[],
  canPrefetch: boolean,
) {
  const [requestedProject, setRequestedProject] = useState<string>();
  const [retry, setRetry] = useState(0);
  const source = useMemo(() => ({
    projectId, project, metadata, cache: new Map<string, VisualizationContext>(),
  }), [projectId, project, metadata]);
  const params = new URLSearchParams();
  if (group) params.set("group", group);
  if (genes.length) params.set("genes", genes.join(","));
  const query = params.size ? `?${params}` : "";
  const [response, setResponse] = useState<{
    source: typeof source; query: string; failed: boolean;
  } | null>(null);
  const failed = response?.source === source && response.query === query && response.failed;
  const requested = !!projectId && requestedProject === projectId;
  const request = useCallback(() => {
    setRequestedProject(projectId);
    if (failed) {
      setResponse(null);
      setRetry(n => n + 1);
    }
  }, [projectId, failed]);

  useEffect(() => {
    if (!canPrefetch || requested || !projectId) return;
    const prefetch = () => setRequestedProject(projectId);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(prefetch, 250);
    return () => clearTimeout(id);
  }, [canPrefetch, requested, projectId]);

  useEffect(() => {
    if (!requested || !source.project || source.cache.has(query)) return;
    if (source.project.project_id && source.project.project_id !== source.projectId) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch(`${API_BASE}/projects/${source.projectId}/visualization-context${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Visualization context is unavailable.");
        const context: VisualizationContext = await response.json();
        if (controller.signal.aborted) return;
        source.cache.set(query, context);
        if (source.cache.size > 4) source.cache.delete(source.cache.keys().next().value!);
        setResponse({ source, query, failed: false });
      } catch {
        if (!controller.signal.aborted) setResponse({ source, query, failed: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [source, query, requested, retry]);
  const context = source.cache.get(query) ?? null;
  return { context, loading: !context && !failed, failed, request };
}
