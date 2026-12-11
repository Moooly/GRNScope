import { API_BASE } from "../../../_lib/apiConfig";
import { apiFetch } from "../../../_lib/clientIdentity";
import type { AlgorithmStoredResult } from "./types";

export const COMPLETED_RESULTS_ERROR_MESSAGE =
  "We couldn't load the saved algorithm results. Please try again.";
const resultRevisions = new WeakMap<AlgorithmStoredResult, string>();

type CompletedResultRow = {
  algorithm_id?: string;
  status?: string;
  completed_at?: string | null;
  completed_at_timestamp?: number | null;
  started_at?: string | null;
  result_path?: string | null;
};

export async function loadCompletedAlgorithmResults(
  projectId: string,
  currentResults: Record<string, AlgorithmStoredResult> = {},
  options: {
    onProgress?: (results: Record<string, AlgorithmStoredResult>) => void;
    signal?: AbortSignal;
    coordinateSpecies?: string | null;
  } = {}
) {
  const resultsResponse = await apiFetch(`${API_BASE}/projects/${projectId}/results`, {
    signal: options.signal,
  });

  if (!resultsResponse.ok) {
    throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
  }

  const resultsData = await resultsResponse.json();
  const resultRows = Array.isArray(resultsData.results)
    ? (resultsData.results as CompletedResultRow[])
    : [];
  const completedRows = resultRows.filter(
    (item): item is { algorithm_id: string; status: string } =>
      Boolean(item.algorithm_id) && item.status === "Completed"
  );
  const revisions = new Map(completedRows.map((item) => [item.algorithm_id,
    JSON.stringify([resultsData.job_id, item]),
  ]));
  const next: Record<string, AlgorithmStoredResult> = {};

  Object.entries(currentResults).forEach(([algorithmId, result]) => {
    const sameSpecies = options.coordinateSpecies === undefined ||
      (result.genome_reference?.species ?? null) === options.coordinateSpecies;
    if (sameSpecies && resultRevisions.get(result) === revisions.get(algorithmId) && revisions.has(algorithmId)) {
      next[algorithmId] = result;
    }
  });


  const missingRows = completedRows.filter((item) => !next[item.algorithm_id]);
  // Bound the number of large edge payloads being read and parsed at once.
  for (let index = 0; index < missingRows.length; index += 4) {
    const batch = missingRows.slice(index, index + 4);
    const results = await Promise.all(batch.map(async ({ algorithm_id: id }) => {
      const response = await apiFetch(
        `${API_BASE}/projects/${projectId}/results/${id}`, { signal: options.signal },
      );
      if (!response.ok) throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
      const { result } = await response.json() as { result?: AlgorithmStoredResult };
      if (!result) throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
      const normalized = { ...result, algorithm_id: result.algorithm_id || id };
      // The global scope's edges repeat the main list, so the API sends them once.
      if (normalized.scopes?.global && !normalized.scopes.global.top_edges) {
        normalized.scopes = {
          ...normalized.scopes,
          global: { ...normalized.scopes.global, top_edges: normalized.top_edges },
        };
      }
      resultRevisions.set(normalized, revisions.get(id)!);
      return normalized;
    }));
    for (const result of results) next[result.algorithm_id] = result;
  }

  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const unchanged = Object.keys(next).length === Object.keys(currentResults).length &&
    Object.entries(next).every(([id, result]) => currentResults[id] === result);
  const results = unchanged ? currentResults : next;
  options.onProgress?.(results);
  return results;
}
