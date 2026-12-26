"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../../../_lib/clientIdentity";
import { API_BASE } from "../../../_lib/apiConfig";

export type ExpressionBin = { bin: number; time: number; n: number; mean: number[]; quartiles: number[] };
export type ExpressionLineage = { name: string; time: (number | null)[]; bins: ExpressionBin[] };
export type ExpressionReport = {
  ids: string[];
  cells: number;
  genes: number;
  label: string;
  nonzero: number;
  quantiles: number[];
  expression: number[];
  activity?: number[];
  activity_quantiles?: number[];
  targets: string[];
  target_means: number[];
  embedding?: { x: number[]; y: number[]; genes: number; variance: number[] };
  lineages: ExpressionLineage[];
  time_unavailable?: boolean;
};

const post = (projectId: string, body: string, signal?: AbortSignal) =>
  apiFetch(`${API_BASE}/projects/${projectId}/expression-report`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body, signal,
  });

/** Expression of a gene across the cells of a scope, with a score for `targets` when given. */
export function useExpressionReport(projectId: string, scope: string, gene: string, targets: string[]) {
  const body = JSON.stringify({ scope_id: scope, gene, targets });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; error?: string; data?: ExpressionReport }>();
  const key = JSON.stringify([projectId, attempt, body]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await post(projectId, body, controller.signal);
        const data = await response.json();
        if (!response.ok)
          throw new Error(typeof data.detail === "string" ? data.detail : "Expression summary is unavailable.");
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({ key, error: error instanceof Error ? error.message : "Expression data unavailable." });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, key, projectId]);
  const current = result?.key === key ? result : undefined;
  return {
    key,
    data: current?.data,
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
    /** Every cell, where the report itself holds a sample. */
    exportCells: async () => {
      const response = await post(projectId, JSON.stringify({ scope_id: scope, gene, targets, export: true }));
      if (!response.ok) throw new Error("Could not export the expression values.");
      return response.blob();
    },
  };
}
