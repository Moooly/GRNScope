import { API_BASE } from "../../../_lib/apiConfig";
import { apiFetch } from "../../../_lib/clientIdentity";
import type { AlgorithmResultEdge, AlgorithmStoredResult } from "./types";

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
  result_revision?: string | null;
};

// Compact batches share field names across uniform edge lists. Decode each
// list in place before publishing it, including the two independent groups.
function unpackEdges(payload: { top_edges?: AlgorithmResultEdge[]; edge_fields?: string[] }) {
  const fields = payload.edge_fields;
  if (!fields) return;
  if (!Array.isArray(fields) || !Array.isArray(payload.top_edges) ||
      !fields.includes("source") || !fields.includes("target") || fields.includes("__proto__")) {
    throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
  }
  const rows = payload.top_edges;
  // Start with the whole shape to avoid growing a dictionary for every row.
  const template = Object.fromEntries(fields.map(key => [key, null]));
  for (let i = 0; i < rows.length; i++) {
    const values = rows[i];
    if (!Array.isArray(values) || values.length !== fields.length) {
      throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
    }
    const edge: Record<string, unknown> = { ...template };
    for (let j = 0; j < fields.length; j++) edge[fields[j]] = values[j];
    rows[i] = edge as AlgorithmResultEdge;
  }
  delete payload.edge_fields;
}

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
  if (!Array.isArray(resultsData?.results)) throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
  const resultRows = resultsData.results as CompletedResultRow[];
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


  const normalizeResult = (id: string, result: AlgorithmStoredResult) => {
    unpackEdges(result);
    for (const scope of Object.values(result.scopes ?? {})) unpackEdges(scope);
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
  };

  let missingRows = completedRows.filter((item) => !next[item.algorithm_id]);

  // Fast path: fetch all missing completed algorithms in one gzipped roundtrip.
  if (missingRows.length > 1) {
    try {
      const requested = missingRows.map((item) => item.algorithm_id).join(",");
      const batchResponse = await apiFetch(
        `${API_BASE}/projects/${projectId}/results/batch?algorithms=${encodeURIComponent(requested)}&compact=true`,
        { signal: options.signal },
      );
      if (batchResponse.ok) {
        const payload = (await batchResponse.json()) as {
          results?: Record<string, AlgorithmStoredResult>;
        };
        const batchResults = payload.results ?? {};
        for (const item of missingRows) {
          const found = batchResults[item.algorithm_id] ?? batchResults[item.algorithm_id.toUpperCase()];
          if (found) {
            next[item.algorithm_id] = normalizeResult(item.algorithm_id, found);
          }
        }
        missingRows = missingRows.filter((item) => !next[item.algorithm_id]);
      }
    } catch (batchError) {
      if (options.signal?.aborted) throw batchError;
      // Fall back to per-algorithm requests below.
    }
  }

  // Fallback / single-item path: bounded parallel fetch.
  for (let index = 0; index < missingRows.length; index += 4) {
    const batch = missingRows.slice(index, index + 4);
    const results = await Promise.all(batch.map(async ({ algorithm_id: id }) => {
      const response = await apiFetch(
        `${API_BASE}/projects/${projectId}/results/${id}`, { signal: options.signal },
      );
      if (!response.ok) throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
      const { result } = await response.json() as { result?: AlgorithmStoredResult };
      if (!result) throw new Error(COMPLETED_RESULTS_ERROR_MESSAGE);
      return normalizeResult(id, result);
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
