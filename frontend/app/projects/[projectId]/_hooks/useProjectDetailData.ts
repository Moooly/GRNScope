"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AlgorithmCatalogItem,
  AlgorithmStoredResult,
  MetadataManifest,
  ProjectJob,
  ProjectManifest,
} from "../_lib/types";
import { startPolling } from "../../../_lib/polling";
import { loadCompletedAlgorithmResults, COMPLETED_RESULTS_ERROR_MESSAGE } from "../_lib/loadResults";
import { API_BASE } from "../../../_lib/apiConfig";
import type { BackendAlgorithmEntry } from "../../../_lib/apiContracts";
import { apiFetch } from "../../../_lib/clientIdentity";
import {
  getCachedResults,
  setCachedResults,
} from "../_lib/resultsCache";

const POLL_INTERVAL_MS = 5000;
let cachedAlgorithmCatalog: AlgorithmCatalogItem[] | null = null;
let algorithmCatalogPromise: Promise<AlgorithmCatalogItem[] | null> | null = null;

function loadAlgorithmCatalogOnce(): Promise<AlgorithmCatalogItem[] | null> {
  if (cachedAlgorithmCatalog) return Promise.resolve(cachedAlgorithmCatalog);
  if (!algorithmCatalogPromise) {
    algorithmCatalogPromise = fetch(`${API_BASE}/algorithms`)
      .then(async (response) => {
        if (!response.ok) return null;
        const data = (await response.json()) as BackendAlgorithmEntry[];
        cachedAlgorithmCatalog = data.filter((algorithm) => algorithm.active).map(mapBackendAlgorithm);
        return cachedAlgorithmCatalog;
      })
      .catch(() => null)
      .finally(() => {
        if (!cachedAlgorithmCatalog) algorithmCatalogPromise = null;
      });
  }
  return algorithmCatalogPromise;
}
function getDockerVersion(dockerImage: string) {
  const parts = dockerImage.split(":");
  return parts.length > 1 ? parts[parts.length - 1] : dockerImage;
}

function mapBackendAlgorithm(algorithm: BackendAlgorithmEntry): AlgorithmCatalogItem {
  return {
    id: algorithm.id,
    name: algorithm.name,
    description: algorithm.description,
    category: algorithm.category,
    requiresPseudotime: algorithm.requires_pseudotime,
    directed: algorithm.directed,
    signed: algorithm.signed,
    publication: algorithm.publication_title,
    year: algorithm.year,
    journal: algorithm.journal,
    dockerVersion: getDockerVersion(algorithm.docker_image),
    paperUrl: algorithm.publication_url,
  };
}

type UseProjectDetailDataArgs = {
  projectId?: string;
  isDemoRoute: boolean;
};

export type PseudotimeEstimationState = {
  status?: string;
  error_message?: string | null;
  is_estimated?: boolean;
  has_pseudotime?: boolean;
  lineage_count?: number | null;
} | null;

export default function useProjectDetailData({ projectId, isDemoRoute }: UseProjectDetailDataArgs) {
  const [project, setProject] = useState<ProjectManifest | null>(null);
  const [metadata, setMetadata] = useState<MetadataManifest | null>(null);
  const [latestJob, setLatestJob] = useState<ProjectJob | null>(null);
  const [pseudotimeEstimation, setPseudotimeEstimation] =
    useState<PseudotimeEstimationState>(null);
  const [algorithmResults, setAlgorithmResults] = useState<Record<string, AlgorithmStoredResult>>({});
  const [algorithmCatalog, setAlgorithmCatalog] = useState<AlgorithmCatalogItem[]>(
    () => cachedAlgorithmCatalog ?? [],
  );
  const [isLoadingCompletedResults, setIsLoadingCompletedResults] = useState(false);
  const [completedResultsError, setCompletedResultsError] = useState("");
  const [isLoadingProject, setIsLoadingProject] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState("");
  const refreshRef = useRef<{ projectId?: string; run: () => Promise<void> } | null>(null);
  const activeTasksRef = useRef(false);
  const reload = useCallback(() => setReloadNonce((value) => value + 1), []);
  const refreshProjectData = useCallback(async () => {
    const refresh = refreshRef.current;
    if (refresh && refresh.projectId === projectId) await refresh.run();
  }, [projectId]);

  // Mutations can update the job immediately; keep polling in step without
  // tearing down a request when its own response marks the last task complete.
  useEffect(() => {
    activeTasksRef.current = (latestJob?.tasks ?? []).some(
      (task) => ["Queued", "Running", "Stopping"].includes(task.status),
    );
  }, [latestJob]);

  useEffect(() => {
    if (cachedAlgorithmCatalog) {
      setAlgorithmCatalog(cachedAlgorithmCatalog);
      return;
    }
    let cancelled = false;
    void loadAlgorithmCatalogOnce().then((items) => {
      if (!cancelled && items) setAlgorithmCatalog(items);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let disposed = false;
    let request: AbortController | null = null;
    let inFlight = false;
    let currentResults: Record<string, AlgorithmStoredResult> = {};
    // Keep stable manifests when a poll contains no change. This also avoids
    // refetching visualization context and rebuilding graphs every five seconds.
    const publishProject = (value: ProjectManifest | null) =>
      setProject((previous) => JSON.stringify(previous) === JSON.stringify(value) ? previous : value);
    const publishMetadata = (value: MetadataManifest | null) =>
      setMetadata((previous) => JSON.stringify(previous) === JSON.stringify(value) ? previous : value);

    let detailRevision: string | undefined;
    let resultSignature: string | undefined;
    let coordinateSpecies: string | null = null;
    const run = async (initial = false, poll = false) => {
      if (disposed) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      inFlight = true;
      const current = () => !disposed && !controller.signal.aborted;
      const commitResults = (results: Record<string, AlgorithmStoredResult>) => {
        if (!current()) return;
        currentResults = results;
        setAlgorithmResults(results);
      };
      setError("");
      if (!poll) { setCompletedResultsError(""); setIsLoadingCompletedResults(true); }
      if (initial) {
        setIsLoadingProject(true);
        setProject(null);
        setMetadata(null);
        setLatestJob(null);
        setPseudotimeEstimation(null);
        setAlgorithmResults({});
        activeTasksRef.current = false;
      }
      let metadataPromise: Promise<void> | undefined;
      let projectLoaded = false;
      try {
        let job: ProjectJob | null = null;
        let refreshDetails = true;
        if (poll) {
          const response = await apiFetch(`${API_BASE}/projects/${projectId}/status`, { signal: controller.signal });
          if (!response.ok || !current()) return;
          const status = await response.json();
          if (!current()) return;
          projectLoaded = true;
          job = status.latest_job ?? null;
          refreshDetails = !status.detail_revision || status.detail_revision !== detailRevision;
        }
        if (refreshDetails) {
          // Kick off metadata in parallel with project manifest on initial load
          // to eliminate a sequential network waterfall.
          const earlyMetadataFetch = initial
            ? apiFetch(`${API_BASE}/projects/${projectId}/metadata`, { signal: controller.signal }).catch(() => null)
            : null;
          let response: Response | undefined;
          for (let attempt = 0; attempt < (initial ? 3 : 1); attempt += 1) {
            try {
              response = await apiFetch(`${API_BASE}/projects/${projectId}`, { signal: controller.signal });
              if (response.ok || response.status === 404) break;
            } catch {
              if (!current()) return;
            }
            if (initial && attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500));
            if (!current()) return;
          }
          if (!response?.ok) throw new Error("We couldn't load this project. Please try again.");
          const payload = await response.json();
          if (!current()) return;
          projectLoaded = true;
          const declaredSpecies = String(payload.project?.preprocessing?.dataset_species ?? payload.project?.dataset_species ?? "").trim().toLowerCase();
          coordinateSpecies = isDemoRoute ? "human" : ["human", "mouse"].includes(declaredSpecies) ? declaredSpecies : null;
          job = payload.latest_job ?? null;
          publishProject(payload.project ?? null);
          setPseudotimeEstimation(payload.pseudotime_estimation ?? null);
          setIsLoadingProject(false);
          metadataPromise = (earlyMetadataFetch ?? apiFetch(`${API_BASE}/projects/${projectId}/metadata`, { signal: controller.signal }))
            .then(async metaResponse => {
              if (!metaResponse?.ok) return;
              const data = await metaResponse.json();
              if (current()) {
                publishMetadata(data.metadata ?? null);
                detailRevision = payload.detail_revision;
              }
            }).catch(() => {});
        }
        const active = (job?.tasks ?? []).some((task) => ["Queued", "Running", "Stopping"].includes(task.status));
        activeTasksRef.current = active;
        setLatestJob((previous) => JSON.stringify(previous) === JSON.stringify(job) ? previous : job);
        const signature = JSON.stringify([coordinateSpecies, job?.job_id, job?.tasks.filter(t => t.status === "Completed")]);
        if (poll && signature === resultSignature) return;
        setCompletedResultsError("");
        setIsLoadingCompletedResults(true);

        if (initial && !active) {
          // A rerun in another tab may keep the job ID. Validate revisions
          // before exposing cached edges to the graph or its export actions.
          currentResults = getCachedResults(projectId, job?.job_id) ?? {};
        }
        // Counts, exports and fitted coefficients all require complete networks.
        const loadResults = () => loadCompletedAlgorithmResults(projectId, currentResults, {
          signal: controller.signal, coordinateSpecies,
        });
        let fullResults;
        try {
          fullResults = await loadResults();
        } catch (error) {
          if (!initial || !current()) throw error;
          fullResults = await loadResults();
        }
        if (!current()) return;
        resultSignature = signature;
        commitResults(fullResults);
        if (!active) setCachedResults(projectId, job?.job_id, fullResults);
      } catch (loadError) {
        if (!current()) return;
        if (poll && !projectLoaded) return;
        if (projectLoaded) setCompletedResultsError(COMPLETED_RESULTS_ERROR_MESSAGE);
        else setError(loadError instanceof Error ? loadError.message : "We couldn't load this project. Please try again.");
      } finally {
        await metadataPromise;
        if (current()) {
          inFlight = false;
          setIsLoadingProject(false);
          setIsLoadingCompletedResults(false);
        }
      }
    };

    refreshRef.current = { projectId, run: () => run() };
    void run(true);
    const stopPolling = startPolling(async () => {
      if (!inFlight && activeTasksRef.current && !isDemoRoute) await run(false, true);
    }, POLL_INTERVAL_MS);
    return () => {
      disposed = true;
      request?.abort();
      stopPolling();
      refreshRef.current = null;
    };
  }, [isDemoRoute, projectId, reloadNonce]);

  return {
    project,
    metadata,
    latestJob,
    pseudotimeEstimation,
    algorithmResults,
    algorithmCatalog,
    isLoadingCompletedResults,
    completedResultsError,
    isLoadingProject,
    error,
    reload,
    refreshProjectData,
    setLatestJob,
  };
}
