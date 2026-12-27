"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Core } from "cytoscape";
import ProjectHeader from "./_components/ProjectHeader";
import DatasetMenu, { type DataChoice, type DatasetMenuItem } from "./_components/DatasetMenu";
import DemoAbout from "./_components/DemoAbout";
import ProjectShareLink, { SharedProjectBadge } from "./_components/ProjectShareLink";
import ResultsControlsSection from "./_components/ResultsControlsSection";
import FileDownloadMenuModal from "./_components/FileDownloadMenuModal";
import type { MethodGeneAdjustment } from "./_components/DatasetPreprocessingSection";
import DatasetValidationIssuesSection from "./_components/DatasetValidationIssuesSection";
import AnalysisNavigation, { availablePanels, type PanelName } from "./_components/AnalysisNavigation";
import ResultsHubSection from "./_components/ResultsHubSection";
import ResultsHubViewSelector, {
  RESULTS_VIEW_LABELS,
  resultsViewFromParam,
  type ResultsHubView,
} from "./_components/ResultsHubViewSelector";
import { exportNetworkFigure, type NetworkFigureContext } from "./_components/networkFigureExport";
import {
  appendNetworkExportLegend,
  getSvgExportSize,
  inlineSvgComputedStyles,
} from "./_lib/svgExport";
import { useVisualizationContext } from "./_hooks/useVisualizationContext";
import { useGroupComparison } from "./_hooks/useGroupComparison";
import { useLiteratureLinks } from "./_hooks/useLiteratureLinks";
import { literatureCitation } from "./_components/network/literature";
import AnalysisSetupSection from "./_components/AnalysisSetupSection";
import StopProjectModal from "../_components/StopProjectModal";
import useProjectDetailData from "./_hooks/useProjectDetailData";
import { coordinateMatchesReference, referenceForProject } from "./_lib/genomeCoordinates";
import { DEMO_DATASETS, demoDatasetFor, demoHref, isDemoId } from "./_lib/demo";
import { clearCachedResults } from "./_lib/resultsCache";
import { API_BASE } from "../../_lib/apiConfig";
import { apiFetch } from "../../_lib/clientIdentity";
import { formatFileNameForDisplay } from "../_lib/formatFileName";
import { modalDialog } from "../../_lib/modalDialog";
import { MODAL_EXIT_MS } from "../../_lib/motion";
import { useEscapeKey } from "../../_lib/useEscapeKey";
import { startPendingProjectUpload } from "../_lib/pendingProjectUpload";

import {
  type AggregatedEdge,
  type AlgorithmResultEdge,
  type MetadataManifest,
  type NodeInfo,
  type ProjectJob,
  type ProjectManifest,
} from "./_lib/types";
import {
  assignAverageRanks,
  consensusConfidence,
  edgesForScope,
  numericConfidenceScore,
  numericEdgeConfidence,
  numericEdgeScore,
  numericEvidenceScore,
  numericMeanPercentile,
  numericOptionalProbability,
  numericSignedEdgeScore,
  numericStability,
  signOf,
} from "./_lib/resultScores";
import { clamp } from "./_lib/utils";

const loadingView = () => <p role="status" className="p-5 text-sm text-slate-600">Loading view…</p>;
const loadNetwork = () => import("./_components/NetworkVisualizationSection");
const NetworkVisualizationSection = dynamic(loadNetwork, { loading: loadingView });
const AlgorithmCardsSection = dynamic(() => import("./_components/AlgorithmCardsSection"), { loading: loadingView });
const DatasetPreprocessingSection = dynamic(() => import("./_components/DatasetPreprocessingSection"), { loading: loadingView });
const loadResultsInsights = () => import("./_components/ResultsInsightsSection");
const loadPerturbation = () => import("./_components/PerturbationAnalysisSection");
const loadGroups = () => import("./_components/GroupComparisonSection");
const GroupComparisonSection = dynamic(loadGroups, { loading: loadingView });
const RegulatoryInsights = dynamic(() => import("./_components/RegulatoryInsights"), { loading: loadingView });
const ResultsInsightsSection = dynamic(loadResultsInsights, { loading: loadingView });
const PerturbationAnalysisSection = dynamic(loadPerturbation, { loading: loadingView });
const ResultsGuideModal = dynamic(() => import("./_components/ResultsGuideModal"), { ssr: false });
const AlgorithmErrorPopover = dynamic(() => import("./_components/AlgorithmErrorPopover"), { ssr: false });

/** Evidence threshold a project opens with, until the reader changes it. */
const DEFAULT_EVIDENCE_THRESHOLD = 0.55;

const CONFIDENCE_STABILITY_TOP_K = 10;
/** Results Settings a reader chose for a project, kept in this browser so the
 * next visit opens where they left it instead of at the automatic cut. */
type StoredResultSettings = { evidence: number; confidence: number; direction: number; sign: number; consensus: number };
const resultSettingsKey = (projectId: string) => `grnscope:result-settings:${projectId}`;
function readResultSettings(projectId: string): StoredResultSettings | null {
  try {
    const raw = window.localStorage.getItem(resultSettingsKey(projectId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<StoredResultSettings>;
    const ok = (x: unknown) => typeof x === "number" && Number.isFinite(x);
    return ok(v.evidence) && ok(v.confidence) && ok(v.direction) && ok(v.sign) && ok(v.consensus) ? v as StoredResultSettings : null;
  } catch { return null; }
}
function writeResultSettings(projectId: string, value: StoredResultSettings) {
  try { window.localStorage.setItem(resultSettingsKey(projectId), JSON.stringify(value)); } catch { /* storage unavailable: nothing to remember */ }
}
// Shown for algorithm failures that aren't user-actionable (most are internal).
const GENERAL_ALGORITHM_FAILURE_MESSAGE =
  "This algorithm couldn't finish. This is usually a temporary processing issue on our side, not a problem with your data. Try running it again, and contact us if it keeps failing.";
const CELLORACLE_SPECIES_ERROR_TYPE = "celloracle_species_mismatch";

function markJobTasksStopping(
  job: ProjectJob | null,
  shouldStop: (algorithmId: string) => boolean,
) {
  if (!job) return job;

  let changed = false;
  const tasks = job.tasks.map((task) => {
    if (
      !shouldStop(task.algorithm_id) ||
      (task.status !== "Running" && task.status !== "Queued")
    ) {
      return task;
    }

    changed = true;
    return {
      ...task,
      status: "Stopping",
      progress_label: "Stopping",
    };
  });

  return changed
    ? {
        ...job,
        overall_status: "Stopping",
        tasks,
      }
    : job;
}

function isCellOracleSpeciesMismatch(
  algorithmId: string,
  errorMessage: string,
) {
  if (algorithmId.toUpperCase() !== "CELLORACLE") return false;
  const normalized = errorMessage.toLowerCase();
  const identifiesBaseNetwork =
    normalized.includes("base grn") ||
    normalized.includes("base regulatory network") ||
    normalized.includes("tf info");
  const identifiesDatasetMismatch =
    normalized.includes("no overlap") &&
    (normalized.includes("scrna-seq") ||
      normalized.includes("transcription factor") ||
      normalized.includes("species"));
  return identifiesBaseNetwork && identifiesDatasetMismatch;
}

const ALGORITHM_GENE_LIMIT_DEFAULTS: Record<string, number> = {
  PIDC: 500,
  PPCOR: 500,
  SINCERITIES: 500,
  SCRIBE: 300,
  SINGE: 500,
  GRISLI: 500,
  GRNVBEM: 500,
};
const ALGORITHM_GENE_ADJUSTMENT_REASONS: Record<string, string> = {
  PIDC: "Keeps triplet calculations practical.",
  PPCOR: "Keeps partial-correlation statistics valid and practical.",
  SINCERITIES: "Keeps partial-correlation calculations stable.",
  SCRIBE: "Keeps pairwise information calculations practical.",
  SINGE: "Keeps lagged calculations practical.",
  GRISLI: "Keeps velocity and stability calculations practical.",
  GRNVBEM: "Keeps dense Bayesian calculations practical.",
};

type GeneCoordinateInfo = {
  coordinate_species?: string | null;
  coordinate_assembly?: string | null;
  chromosome?: string | null;
  start?: number | null;
  end?: number | null;
  strand?: string | null;
  gene_type?: string | null;
  gene_id?: string | null;
};

const edgeKeyFor = (source: string, target: string) => `${source}|||${target}`;

export default function ProjectDetailPage() {
  const params = useParams<{ projectId: string }>();
  const routeProjectId = Array.isArray(params?.projectId) ? params.projectId[0] : params?.projectId;
  const projectId = routeProjectId === "sample" ? "demo" : routeProjectId;
  const isDemoRoute = isDemoId(projectId);
  return <ProjectDetailContent key={projectId} projectId={projectId} isDemoRoute={isDemoRoute} />;
}

function ProjectDetailContent({ projectId, isDemoRoute }: {
  projectId: string;
  isDemoRoute: boolean;
}) {

  const {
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
  } = useProjectDetailData({ projectId, isDemoRoute });
  const [selectedAlgorithmIds, setSelectedAlgorithmIds] = useState<string[]>([]);
  const [chosenScope, setChosenScope] = useState<{ projectId: string | undefined; id: string } | null>(null);
  const [evidenceThreshold, setEvidenceThreshold] = useState(DEFAULT_EVIDENCE_THRESHOLD);
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.8);
  const [directionConfidenceThreshold, setDirectionConfidenceThreshold] = useState(0);
  const [signConfidenceThreshold, setSignConfidenceThreshold] = useState(0);
  const [consensusThreshold, setConsensusThreshold] = useState(1);
  const [hasTouchedConsensusThreshold, setHasTouchedConsensusThreshold] = useState(false);
  const [tableSearch, setTableSearch] = useState("");
  const [networkLayout, setNetworkLayout] = useState<"force" | "hierarchical" | "concentric" | "circular" | "circos">("force");
  const [selectedGene, setSelectedGene] = useState<string | null>(null);
  const [perturbationEntryGene, setPerturbationEntryGene] = useState<string | null>(null);
  const [perturbationGenes, setPerturbationGenes] = useState<string[]>([]);
  const [isolatedGene, setIsolatedGene] = useState<string | null>(null);
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null);
  const [isResultsGuideOpen, setIsResultsGuideOpen] = useState(false);
  const [isAnalysisDrawerOpen, setIsAnalysisDrawerOpen] = useState(false);
  const [isApplyingConfidenceRecoveryRank, setIsApplyingConfidenceRecoveryRank] = useState(false);
  const [confidenceRecoveryRankError, setConfidenceRecoveryRankError] = useState("");
  const [activeAlgorithmError, setActiveAlgorithmError] = useState<{
    task: {
      algorithmId: string;
      errorMessage: string;
      errorType?: string | null;
    };
    anchorElement: HTMLElement;
  } | null>(null);
  const [pendingAlgorithmAction, setPendingAlgorithmAction] = useState<{
    type: "stop" | "rerun";
    algorithmId: string;
    algorithmName: string;
  } | null>(null);
  const [isAlgorithmActionSubmitting, setIsAlgorithmActionSubmitting] = useState(false);
  const [isAlgorithmActionModalClosing, setIsAlgorithmActionModalClosing] = useState(false);
  const [algorithmActionError, setAlgorithmActionError] = useState("");
  const [isStopProjectModalOpen, setIsStopProjectModalOpen] = useState(false);
  const [isStopProjectModalClosing, setIsStopProjectModalClosing] = useState(false);
  const [isStoppingProject, setIsStoppingProject] = useState(false);
  const [stopProjectError, setStopProjectError] = useState("");
  const [backgroundActionError, setBackgroundActionError] = useState("");
  // Instant local view state kept in sync with the URL so tab clicks respond
  // on the very next frame instead of waiting for Next.js searchParams roundtrips.
  const searchParams = useSearchParams();
  const submitted = searchParams.get("submitted") === "1";
  const urlView = resultsViewFromParam(searchParams.get("view")) ?? "network";
  const [requestedView, setRequestedView] = useState<ResultsHubView>(urlView);
  useEffect(() => {
    setRequestedView(urlView);
  }, [urlView]);
  // Fetch the graph code alongside data only when opening the graph.
  useEffect(() => {
    if (requestedView === "network") void loadNetwork().catch(() => {});
  }, [requestedView]);
  const router = useRouter();
  // Which of the two datasets is open, in a project that has two.
  const group = !project?.group_comparison ? null : searchParams.get("group") === "b" ? "b" : "a";
  // A demo address may name a view that the other demo dataset has.
  useEffect(() => {
    const dataset = demoDatasetFor(projectId, urlView);
    if (dataset) router.replace(demoHref(dataset, urlView));
  }, [projectId, router, urlView]);
  const setResultsHubView = useCallback((view: ResultsHubView, panel?: PanelName, data?: Exclude<DataChoice, "differential">) => {
    startTransition(() => {
      setRequestedView(view);
    });
    const params = new URLSearchParams(window.location.search);
    if (panel) params.set("panel", panel);
    else params.delete("panel");
    if (data === "b") params.set("group", "b");
    else if (data) params.delete("group");
    if (view === "network") params.delete("view");
    else params.set("view", RESULTS_VIEW_LABELS[view].toLowerCase());
    const query = params.toString();
    const { pathname, hash, href } = window.location;
    const next = `${pathname}${query ? `?${query}` : ""}${hash}`;
    if (next !== href.slice(window.location.origin.length)) window.history.pushState(null, "", next);
  }, []);
  const [trajectoryRequestedGenes, setTrajectoryRequestedGenes] = useState<string[]>([]);
  const { context: visualizationContext, loading: isVisualizationContextLoading, failed: contextFailed, request: requestContext } =
    useVisualizationContext(projectId, group, project, metadata, trajectoryRequestedGenes,
      !isLoadingCompletedResults && Object.keys(algorithmResults).length > 0);
  const { index: literature, notice: literatureNotice } = useLiteratureLinks(projectId,
    !isLoadingCompletedResults && Object.keys(algorithmResults).length > 0);

  const seededProjectIdRef = useRef<string | null>(null);
  // Set when the reader changes a Results Setting; only then is it remembered.
  const touchedResultSettingsRef = useRef(false);
  const touchResultSettings = () => { touchedResultSettingsRef.current = true; };
  const resultTabsRef = useRef<HTMLDivElement>(null);
  const networkGraphRef = useRef<Core | null>(null);
  const hasAppliedDemoDefaultsRef = useRef(false);
  const algorithmActionCloseTimeoutRef = useRef<number | null>(null);
  const stopProjectCloseTimeoutRef = useRef<number | null>(null);

  const demoProjectFlag = project as (ProjectManifest & { is_demo?: boolean; read_only?: boolean }) | null;
  const demoMetadataFlag = metadata as (MetadataManifest & { is_demo?: boolean; read_only?: boolean }) | null;
  const isDemoProject = isDemoRoute || demoProjectFlag?.is_demo === true || demoMetadataFlag?.is_demo === true;
  // Set by the server when the page was opened through a private link.
  const isSharedProject = !isDemoProject && demoProjectFlag?.read_only === true;
  const isReadOnly = isDemoProject || isSharedProject;

  useEffect(() => {
    return () => {
      if (algorithmActionCloseTimeoutRef.current) {
        window.clearTimeout(algorithmActionCloseTimeoutRef.current);
      }
      if (stopProjectCloseTimeoutRef.current) {
        window.clearTimeout(stopProjectCloseTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!projectId || isDemoRoute) return;

    const uploadPromise = startPendingProjectUpload(projectId, API_BASE);
    if (!uploadPromise) return;

    void uploadPromise
      .catch(() => {
        return undefined;
      })
      .finally(() => {
        void refreshProjectData();
      });
  }, [isDemoRoute, projectId, refreshProjectData]);

  const matrixTreatmentLabel = isDemoProject
    ? "Already log-normalized"
    : metadata?.preprocessing?.matrix_state === "raw"
      ? "Normalized · ln(x + 1)"
      : metadata?.preprocessing?.matrix_state === "normalized"
        ? "ln(x + 1)"
        : metadata?.preprocessing?.matrix_state === "log_normalized"
          ? "Already log-normalized"
          : "Pending";

  const rawJobTasks = useMemo(() => latestJob?.tasks ?? [], [latestJob]);
  const legacyMatrixValidationTask = useMemo(
    () => rawJobTasks.find((task) => task.error_type === "matrix_validation") ?? null,
    [rawJobTasks],
  );
  const matrixValidationError =
    project?.dataset_validation_error ??
    metadata?.dataset_validation_error ??
    (latestJob?.setup_error_type === "matrix_validation"
      ? latestJob.setup_error_message
      : null) ??
    legacyMatrixValidationTask?.error_message ??
    null;
  const setupErrorType =
    latestJob?.setup_error_type ??
    project?.setup_error_type ??
    metadata?.setup_error_type ??
    null;
  const setupErrorMessage =
    latestJob?.setup_error_message ??
    project?.setup_error_message ??
    metadata?.setup_error_message ??
    null;
  const projectSetupError = matrixValidationError ?? setupErrorMessage;
  const isMatrixSetupError =
    Boolean(matrixValidationError) || setupErrorType === "matrix_validation";
  const matrixValidationIssues = useMemo(
    () =>
      project?.dataset_validation_issues ??
      metadata?.dataset_validation_issues ??
      latestJob?.setup_validation_issues ??
      [],
    [latestJob?.setup_validation_issues, metadata?.dataset_validation_issues, project?.dataset_validation_issues],
  );
  const allJobTasks = useMemo(
    () =>
      projectSetupError
        ? rawJobTasks.map((task) => ({
            ...task,
            status: "NotStarted",
            elapsed_seconds: 0,
            error_message: null,
            error_type: null,
            progress_percent: 0,
            progress_label: "Not started",
          }))
        : rawJobTasks,
    [projectSetupError, rawJobTasks],
  );
  const cellOracleTask = useMemo(
    () => allJobTasks.find((task) => task.algorithm_id.toUpperCase() === "CELLORACLE") ?? null,
    [allJobTasks]
  );
  const cellOracleReady = cellOracleTask?.status === "Completed";

  useEffect(() => {
    if (!cellOracleReady || !projectId) {
      setPerturbationGenes([]);
      return;
    }
    const controller = new AbortController();
    void apiFetch(`${API_BASE}/projects/${projectId}/perturbations?genes_only=true${group ? `&group=${group}` : ""}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return [];
        const payload = await response.json();
        return Array.isArray(payload?.perturbations?.eligible_genes)
          ? payload.perturbations.eligible_genes as string[]
          : [];
      })
      .then((genes) => {
        if (!controller.signal.aborted) setPerturbationGenes(genes);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPerturbationGenes([]);
      });
    return () => controller.abort();
  }, [cellOracleReady, projectId, group]);

  // A linked view this project does not have opens the network instead.
  const hasTrajectory =
    metadata?.has_pseudotime === true ||
    visualizationContext?.trajectory?.available === true;
  const hasGroundTruth =
    metadata?.has_ground_truth === true ||
    visualizationContext?.ground_truth?.available === true;
  const hasGroups = Boolean(project?.group_comparison);
  const contextUnknown = !visualizationContext && !contextFailed;
  const resultsHubView: ResultsHubView =
    (requestedView === "perturbation" && !cellOracleReady) ||
    (requestedView === "groups" && project && !hasGroups) ||
    (requestedView === "trajectory" && !hasTrajectory && !contextUnknown) ||
    (requestedView === "benchmark" && !hasGroundTruth && !contextUnknown)
      ? "network"
      : requestedView;

  const panels = availablePanels(resultsHubView);
  const panel = panels.find(item => item === searchParams.get("panel")) ?? panels[0];
  const isAnalysis = panel === "activity";
  // Keep visited top-level tabs mounted (hidden when inactive) so switching
  // Network ↔ Comparison ↔ Trajectory ↔ Benchmark ↔ Perturbation is instant
  // without destroying Cytoscape, respawning its worker, or refetching state.
  const [mountedViews, setMountedViews] = useState<{
    network: boolean;
    insights: boolean;
    perturbation: boolean;
    lastInsightsView: "agreement" | "trajectory" | "benchmark";
  }>(() => ({
    network: resultsHubView === "network",
    insights: resultsHubView === "agreement" || resultsHubView === "trajectory" || resultsHubView === "benchmark",
    perturbation: resultsHubView === "perturbation",
    lastInsightsView:
      resultsHubView === "trajectory" || resultsHubView === "benchmark" ? resultsHubView : "agreement",
  }));
  useEffect(() => {
    setMountedViews({
      network: resultsHubView === "network",
      insights: resultsHubView === "agreement" || resultsHubView === "trajectory" || resultsHubView === "benchmark",
      perturbation: resultsHubView === "perturbation",
      lastInsightsView:
        resultsHubView === "trajectory" || resultsHubView === "benchmark" ? resultsHubView : "agreement",
    });
    // Reset only when switching to a different project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  useEffect(() => {
    setMountedViews((prev) => {
      const nextNetwork = prev.network || resultsHubView === "network";
      const isInsight =
        resultsHubView === "agreement" || resultsHubView === "trajectory" || resultsHubView === "benchmark";
      const nextInsights = prev.insights || isInsight;
      const nextPerturbation = prev.perturbation || resultsHubView === "perturbation";
      const nextLastInsights = isInsight ? resultsHubView : prev.lastInsightsView;
      if (
        nextNetwork === prev.network &&
        nextInsights === prev.insights &&
        nextPerturbation === prev.perturbation &&
        nextLastInsights === prev.lastInsightsView
      ) {
        return prev;
      }
      return {
        network: nextNetwork,
        insights: nextInsights,
        perturbation: nextPerturbation,
        lastInsightsView: nextLastInsights,
      };
    });
  }, [resultsHubView]);

  const projectTitle = DEMO_DATASETS.find(({ id }) => id === projectId)?.label || project?.project_name?.trim() || "Untitled project";
  const documentTitle = `${projectTitle} · ${RESULTS_VIEW_LABELS[resultsHubView]} | GRNScope`;
  useEffect(() => {
    const previousTitle = document.title;
    const apply = () => {
      if (document.title !== documentTitle) document.title = documentTitle;
    };
    apply();
    // Next.js can write the site's default title after this page has loaded.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      // Leave the title alone if the next page has already set its own.
      if (document.title === documentTitle) document.title = previousTitle;
    };
  }, [documentTitle]);

  const completedTasks = useMemo(
    () => allJobTasks.filter((task) => task.status === "Completed"),
    [allJobTasks]
  );

  // A progress tick on a running method should not rebuild every completed
  // network or reset the current method selection.
  const completedKey = JSON.stringify(completedTasks.map(task => task.algorithm_id));
  const completedAlgorithmIds = useMemo<string[]>(() => JSON.parse(completedKey), [completedKey]);

  const loadedCompletedAlgorithmCount = useMemo(() => {
    return completedAlgorithmIds.filter((algorithmId) => Boolean(algorithmResults[algorithmId]))
      .length;
  }, [algorithmResults, completedAlgorithmIds]);

  const isPreparingFinishedResults =
    completedAlgorithmIds.length > 0 &&
    loadedCompletedAlgorithmCount < completedAlgorithmIds.length &&
    isLoadingCompletedResults;


  // When new algorithms finish, merge them into the user's current selection
  // instead of wiping it. The demo project is read-only and already completed,
  // so always select all completed demo algorithms by default.
  const previousCompletedIdsRef = useRef<string[]>([]);
  useEffect(() => {
    if (isDemoRoute) {
      setSelectedAlgorithmIds(completedAlgorithmIds);
      previousCompletedIdsRef.current = completedAlgorithmIds;
      return;
    }

    const previous = previousCompletedIdsRef.current;
    const newlyCompleted = completedAlgorithmIds.filter(
      (id) => !previous.includes(id)
    );

    setSelectedAlgorithmIds((current) => {
      // First completion: select all
      if (previous.length === 0) {
        return completedAlgorithmIds;
      }
      if (newlyCompleted.length === 0) {
        // Drop any selections for algorithms that are no longer completed
        return current.filter((id) => completedAlgorithmIds.includes(id));
      }
      const merged = [...current];
      for (const id of newlyCompleted) {
        if (!merged.includes(id)) merged.push(id);
      }
      return merged.filter((id) => completedAlgorithmIds.includes(id));
    });

    previousCompletedIdsRef.current = completedAlgorithmIds;
  }, [completedAlgorithmIds, isDemoRoute]);

  const availableResultScopes = useMemo(() => {
    const scopeById = new Map<
      string,
      { id: string; label: string; type: string; cellCount?: number; skipped?: boolean }
    >();
    if (!hasGroups) scopeById.set("global", { id: "global", label: "Global", type: "global" });

    completedAlgorithmIds.forEach((algorithmId) => {
      const result = algorithmResults[algorithmId];
      const scopes = result?.scopes;
      if (!scopes) return;

      Object.entries(scopes).forEach(([scopeId, scope]) => {
        const existing = scopeById.get(scopeId);
        scopeById.set(scopeId, {
          id: scopeId,
          label: scope.scope_label || existing?.label || scopeId,
          type: scope.scope_type || existing?.type || "cluster",
          cellCount: scope.cell_count ?? existing?.cellCount,
          // Results of any one method are enough to open a scope.
          skipped: (existing?.skipped ?? true) && scope.status === "Skipped",
        });
      });
    });

    return Array.from(scopeById.values()).sort((a, b) => {
      if (a.id === "global") return -1;
      if (b.id === "global") return 1;
      // Keep the two compared groups in the order the reader chose.
      if (a.type === "group" && b.type === "group") return a.id.localeCompare(b.id);
      return a.label.localeCompare(b.label);
    });
  }, [algorithmResults, completedAlgorithmIds, hasGroups]);

  // Two datasets in one project: each has results of its own.
  const groupNames = useMemo(() => {
    const comparison = project?.group_comparison;
    return comparison ? { a: comparison.group_a, b: comparison.group_b } : null;
  }, [project]);
  const chosenScopeId = chosenScope?.projectId === projectId ? chosenScope?.id : undefined;
  const selectedResultScopeId = groupNames
    ? `group_${group}`
    : availableResultScopes.some((scope) => scope.id === chosenScopeId) ? chosenScopeId! : "global";
  const isGroupScope = groupNames !== null;
  const selectedScopeLabel = groupNames && group
    ? groupNames[group]
    : availableResultScopes.find((scope) => scope.id === selectedResultScopeId)?.label ?? selectedResultScopeId;
  // A method can fail on one dataset only. Counting it there would lower
  // every score.
  const scopeAlgorithmIds = useMemo(() => !isGroupScope ? completedAlgorithmIds : completedAlgorithmIds.filter(
    (id) => algorithmResults[id]?.scopes?.[selectedResultScopeId]?.status === "Completed",
  ), [isGroupScope, completedAlgorithmIds, algorithmResults, selectedResultScopeId]);

  const activeAlgorithmIds = useMemo(() => {
    const active = selectedAlgorithmIds.filter((id) => scopeAlgorithmIds.includes(id));
    return active.length === 0 && isGroupScope ? scopeAlgorithmIds : active;
  }, [scopeAlgorithmIds, selectedAlgorithmIds, isGroupScope]);

  const confidenceRecoveryTopFraction = useMemo(() => {
    const configuredThreshold = Number(project?.confidence_evidence_threshold);
    if (Number.isFinite(configuredThreshold)) {
      const threshold = configuredThreshold > 1 ? configuredThreshold / 100 : configuredThreshold;
      return Math.min(1, Math.max(0, 1 - threshold));
    }

    for (const algorithmId of completedAlgorithmIds) {
      const storedResult = algorithmResults[algorithmId];
      const confidenceSummary =
        selectedResultScopeId === "global"
          ? storedResult?.confidence_summary
          : storedResult?.scopes?.[selectedResultScopeId]?.confidence_summary;
      const storedThreshold = Number(confidenceSummary?.confidence_evidence_threshold);
      if (!Number.isFinite(storedThreshold)) continue;
      const threshold = storedThreshold > 1 ? storedThreshold / 100 : storedThreshold;
      return Math.min(1, Math.max(0, 1 - threshold));
    }

    return 0.2;
  }, [algorithmResults, completedAlgorithmIds, project, selectedResultScopeId]);

  const applyConfidenceRecoveryTopFraction = useCallback(
    async (topFraction: number) => {
      if (!projectId) return;
      setIsApplyingConfidenceRecoveryRank(true);
      setConfidenceRecoveryRankError("");

      try {
        const response = await apiFetch(
          `${API_BASE}/projects/${projectId}/confidence-recovery-rank`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ recovery_top_fraction: topFraction }),
          }
        );
        if (!response.ok) {
          let message = "The recovery rank could not be applied.";
          try {
            const payload = await response.json();
            if (typeof payload?.detail === "string") message = payload.detail;
          } catch {
            // Keep the friendly fallback when the server response is not JSON.
          }
          throw new Error(message);
        }

        await refreshProjectData();
      } catch (error) {
        const message = error instanceof Error ? error.message : "The recovery rank could not be applied.";
        setConfidenceRecoveryRankError(message);
        throw error;
      } finally {
        setIsApplyingConfidenceRecoveryRank(false);
      }
    },
    [projectId, refreshProjectData]
  );

  useEffect(() => {
    if (!isDemoProject || hasAppliedDemoDefaultsRef.current) return;
    // Open on a small, readable network: edges that several methods agree on.
    const agreement = projectId === "demo" ? 7 : 2;
    if (activeAlgorithmIds.length < agreement) return;

    setEvidenceThreshold(DEFAULT_EVIDENCE_THRESHOLD);
    setConfidenceThreshold(0);
    setConsensusThreshold(agreement);
    setHasTouchedConsensusThreshold(true);
    hasAppliedDemoDefaultsRef.current = true;
  }, [isDemoProject, projectId, activeAlgorithmIds.length]);

  const algorithmMetaMap = useMemo(
    () => new Map(algorithmCatalog.map((item) => [item.id, item])),
    [algorithmCatalog]
  );

  const methodGeneAdjustments = useMemo<MethodGeneAdjustment[]>(() => {
    const projectWideGeneCount =
      metadata?.preprocessing_result?.gene_count ?? metadata?.gene_count;
    const cellCount =
      metadata?.preprocessing_result?.cell_count ?? metadata?.cell_count;
    if (typeof projectWideGeneCount !== "number") return [];

    return allJobTasks.flatMap<MethodGeneAdjustment>((task) => {
      const algorithmId = task.algorithm_id.toUpperCase();
      const defaultLimit = ALGORITHM_GENE_LIMIT_DEFAULTS[algorithmId];
      if (!defaultLimit) return [];

      const recordedSummary =
        algorithmResults[task.algorithm_id]?.algorithm_preprocessing ??
        algorithmResults[algorithmId]?.algorithm_preprocessing;
      if (recordedSummary && recordedSummary.applied === false) return [];

      if (
        recordedSummary?.applied === true &&
        typeof recordedSummary.effective_gene_limit === "number"
      ) {
        return [
          {
            algorithmId,
            algorithmName: algorithmMetaMap.get(task.algorithm_id)?.name ?? algorithmId,
            inputGeneCount: recordedSummary.input_gene_count,
            retainedGeneCount: recordedSummary.retained_gene_count,
            effectiveGeneLimit: recordedSummary.effective_gene_limit,
            reason: ALGORITHM_GENE_ADJUSTMENT_REASONS[algorithmId],
            recorded: true,
            geneAuditAvailable:
              recordedSummary.gene_audit_available === true,
          },
        ];
      }

      const configuredValue =
        project?.algorithm_parameters?.[algorithmId]?.maxGenes ??
        project?.resolved_algorithm_parameters?.[algorithmId]?.maxGenes ??
        metadata?.algorithm_parameters?.[algorithmId]?.maxGenes ??
        metadata?.resolved_algorithm_parameters?.[algorithmId]?.maxGenes ??
        defaultLimit;
      const parsedLimit = Number(configuredValue);
      const configuredLimit =
        Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.floor(parsedLimit)
          : defaultLimit;
      const estimatedEffectiveLimit =
        (algorithmId === "PPCOR" || algorithmId === "SINCERITIES") &&
        typeof cellCount === "number"
          ? Math.min(
              configuredLimit,
              Math.max(
                algorithmId === "PPCOR" ? 3 : 2,
                Math.round(cellCount * 0.8) - 1
              )
            )
          : configuredLimit;
      if (projectWideGeneCount <= estimatedEffectiveLimit) return [];

      return [
        {
          algorithmId,
          algorithmName: algorithmMetaMap.get(task.algorithm_id)?.name ?? algorithmId,
          inputGeneCount: projectWideGeneCount,
          retainedGeneCount: estimatedEffectiveLimit,
          effectiveGeneLimit: estimatedEffectiveLimit,
          reason: ALGORITHM_GENE_ADJUSTMENT_REASONS[algorithmId],
          recorded: false,
          geneAuditAvailable: false,
        },
      ];
    });
  }, [
    algorithmMetaMap,
    algorithmResults,
    allJobTasks,
    metadata,
    project,
  ]);

  const stableTFGeneIds = useMemo(() => {
    const metadataWithTFs = metadata as
      | (MetadataManifest & {
          known_tf_genes?: string[];
          known_tf_gene_names?: string[];
        })
      | null;

    const metadataTFList =
      (Array.isArray(metadataWithTFs?.known_tf_genes) ? metadataWithTFs.known_tf_genes : null) ??
      (Array.isArray(metadataWithTFs?.known_tf_gene_names)
        ? metadataWithTFs.known_tf_gene_names
        : null);

    if (!metadataTFList || metadataTFList.length === 0) {
      return new Set<string>();
    }

    return new Set(
      metadataTFList
        .map((gene) => String(gene).trim().toUpperCase())
        .filter((gene) => gene.length > 0)
    );
  }, [metadata]);

  const observedResultGenes = useMemo(() => {
    const allGenes = new Set<string>();
    const sourceGenes = new Set<string>();

    completedAlgorithmIds.forEach((algorithmId) => {
      edgesForScope(algorithmResults[algorithmId], selectedResultScopeId).forEach((edge) => {
        const source = String(edge.source ?? "").trim();
        const target = String(edge.target ?? "").trim();

        if (source) {
          allGenes.add(source);
          sourceGenes.add(source);
        }
        if (target) allGenes.add(target);
      });
    });

    return {
      allGenes: [...allGenes].sort(),
      sourceGenes: [...sourceGenes].sort(),
    };
  }, [algorithmResults, completedAlgorithmIds, selectedResultScopeId]);

  const candidateRegulatorIds = useMemo(() => {
    const observedByUpper = new Map(
      observedResultGenes.allGenes.map((gene) => [gene.toUpperCase(), gene])
    );
    const knownTFsInResults = [...stableTFGeneIds]
      .map((gene) => observedByUpper.get(gene))
      .filter((gene): gene is string => Boolean(gene));

    return (knownTFsInResults.length > 0
      ? knownTFsInResults
      : observedResultGenes.sourceGenes
    ).sort();
  }, [observedResultGenes, stableTFGeneIds]);

  const candidateTargetIds = useMemo(
    () => observedResultGenes.allGenes,
    [observedResultGenes]
  );

  const visualTFGeneIds = useMemo(() => {
    if (stableTFGeneIds.size > 0) return stableTFGeneIds;
    return new Set(candidateRegulatorIds.map((gene) => gene.toUpperCase()));
  }, [candidateRegulatorIds, stableTFGeneIds]);

  const standardizedAlgorithmEdgeRows = useMemo(() => {
    const next: Record<string, AggregatedEdge[]> = {};
    const candidateRegulatorSet = new Set(candidateRegulatorIds);
    const candidateTargetSet = new Set(candidateTargetIds);
    const regulatorCount = Math.max(candidateRegulatorIds.length, 1);

    completedAlgorithmIds.forEach((algorithmId) => {
      const algorithmMeta = algorithmMetaMap.get(algorithmId);
      const isDirected = algorithmMeta?.directed ?? true;
      const isSigned = algorithmMeta?.signed ?? false;
      const storedResult = algorithmResults[algorithmId];
      const confidenceSummary =
        selectedResultScopeId === "global"
          ? storedResult?.confidence_summary
          : storedResult?.scopes?.[selectedResultScopeId]?.confidence_summary;
      const bootstrapVerified =
        confidenceSummary?.resampling_scheme ===
          "cell_bootstrap_with_replacement_v1" &&
        confidenceSummary?.sampling_with_replacement === true;
      const bootstrapRunCount = Number(confidenceSummary?.bootstrap_runs);
      const scoreByEdge = new Map<
        string,
        {
          source: string;
          target: string;
          rawScore: number;
          signedScore: number;
          edge: AlgorithmResultEdge;
        }
      >();

      const addCandidateScore = (
        source: string,
        target: string,
        rawScore: number,
        signedScore: number,
        edge: AlgorithmResultEdge
      ) => {
        if (source === target) return;
        if (!candidateRegulatorSet.has(source) || !candidateTargetSet.has(target)) {
          return;
        }

        const key = edgeKeyFor(source, target);
        const current = scoreByEdge.get(key);

        if (!current || Math.abs(rawScore) > Math.abs(current.rawScore)) {
          scoreByEdge.set(key, { source, target, rawScore, signedScore, edge });
        }
      };

      edgesForScope(algorithmResults[algorithmId], selectedResultScopeId).forEach((edge) => {
        const source = String(edge.source ?? "").trim();
        const target = String(edge.target ?? "").trim();
        const rawScore = numericEdgeScore(edge);
        const signedScore = numericSignedEdgeScore(edge);

        if (!source || !target) return;

        addCandidateScore(source, target, rawScore, signedScore, edge);

        if (!isDirected) {
          addCandidateScore(target, source, rawScore, signedScore, edge);
        }
      });

      const entriesByTarget = new Map<
        string,
        {
          source: string;
          target: string;
          rawScore: number;
          signedScore: number;
          edge: AlgorithmResultEdge;
        }[]
      >();

      scoreByEdge.forEach((entry) => {
        const entries = entriesByTarget.get(entry.target) ?? [];
        entries.push(entry);
        entriesByTarget.set(entry.target, entries);
      });

      const rows: AggregatedEdge[] = [];

      entriesByTarget.forEach((entries) => {
        const sortedEntries = entries.sort((a, b) => {
          const scoreDelta = Math.abs(b.rawScore) - Math.abs(a.rawScore);
          if (scoreDelta !== 0) return scoreDelta;
          return a.source.localeCompare(b.source);
        });

        let index = 0;
        while (index < sortedEntries.length) {
          const weight = Math.abs(sortedEntries[index].rawScore);
          let tieEnd = index + 1;
          while (
            tieEnd < sortedEntries.length &&
            Math.abs(sortedEntries[tieEnd].rawScore) === weight
          ) {
            tieEnd += 1;
          }

          const rank = ((index + 1) + tieEnd) / 2;

          for (let i = index; i < tieEnd; i++) {
            const entry = sortedEntries[i];
            // Per-target percentile rank from the confidence-score pipeline:
            // pctl_ij = 1 - (rank_ij - 1) / (|T| - 1)
            // A value near 1 means this regulator is highly ranked for this target.
            const percentile =
              regulatorCount <= 1
                ? 1
                : clamp(1 - (rank - 1) / (regulatorCount - 1), 0, 1);
            const backendMeanPercentile = numericMeanPercentile(entry.edge);
            const backendStability = numericStability(entry.edge);
            const backendConfidence = numericEdgeConfidence(entry.edge);
            const evidence = numericEvidenceScore(entry.edge, percentile);
            const confidence = numericConfidenceScore(entry.edge, percentile);
            const meanPercentile = backendMeanPercentile ?? percentile;
            const stability = backendStability ?? (rank <= CONFIDENCE_STABILITY_TOP_K ? 1 : 0);
            const signVote = isSigned ? signOf(entry.signedScore) : 0;
            const bootstrapSignConfidence = numericOptionalProbability(
              entry.edge.bootstrap_sign_confidence,
            );
            const bootstrapSignCoverage = numericOptionalProbability(
              entry.edge.bootstrap_sign_coverage,
            );
            const bootstrapPositiveProbability = numericOptionalProbability(
              entry.edge.bootstrap_positive_probability,
            );
            const bootstrapNegativeProbability = numericOptionalProbability(
              entry.edge.bootstrap_negative_probability,
            );
            const bootstrapSignReference =
              entry.edge.bootstrap_sign_reference === "full_data" ||
              entry.edge.bootstrap_sign_reference === "bootstrap_mean"
                ? entry.edge.bootstrap_sign_reference
                : null;
            const hasVerifiedSignDistribution =
              bootstrapVerified &&
              bootstrapSignCoverage !== null &&
              bootstrapPositiveProbability !== null &&
              bootstrapNegativeProbability !== null;
            const direction =
              isDirected || !candidateRegulatorSet.has(entry.target) ? 1 : 0;
            const supportingAlgorithms =
              (backendStability !== null
                ? backendStability > 0
                : evidence >= 0.5 || rank <= CONFIDENCE_STABILITY_TOP_K)
                ? [algorithmId]
                : [];

            rows.push({
              key: `${algorithmId}-${entry.source}-${entry.target}`,
              source: entry.source,
              target: entry.target,
              score: evidence,
              confidence,
              bootstrapVerified,
              bootstrapSelectedRuns: Number.isFinite(
                Number(entry.edge.selected_runs),
              )
                ? Number(entry.edge.selected_runs)
                : undefined,
              bootstrapRunCount: Number.isFinite(bootstrapRunCount)
                ? bootstrapRunCount
                : undefined,
              evidenceCiLower: Number.isFinite(
                Number(entry.edge.evidence_ci_lower),
              )
                ? Number(entry.edge.evidence_ci_lower)
                : null,
              evidenceCiUpper: Number.isFinite(
                Number(entry.edge.evidence_ci_upper),
              )
                ? Number(entry.edge.evidence_ci_upper)
                : null,
              bootstrapSignConfidence,
              bootstrapSignCoverage,
              bootstrapPositiveProbability,
              bootstrapNegativeProbability,
              bootstrapSignedSelectedRuns:
                entry.edge.signed_selected_runs === null ||
                entry.edge.signed_selected_runs === undefined
                  ? undefined
                  : Number(entry.edge.signed_selected_runs),
              bootstrapSignAgreeingRuns:
                entry.edge.sign_agreeing_runs === null ||
                entry.edge.sign_agreeing_runs === undefined
                  ? undefined
                  : Number(entry.edge.sign_agreeing_runs),
              bootstrapSignReference,
              stability,
              meanPercentile,
              count: supportingAlgorithms.length,
              rank,
              supportingAlgorithms,
              perAlgorithmScores: {
                [algorithmId]: evidence,
              },
              perAlgorithmConfidences:
                backendConfidence === null
                  ? {}
                  : {
                      [algorithmId]: backendConfidence,
                    },
              perAlgorithmRawScores: {
                [algorithmId]: entry.signedScore,
              },
              perAlgorithmSigns: {
                [algorithmId]: signVote,
              },
              direction,
              directionConfidence: direction === 1 ? 1 : null,
              directionCoverage: isDirected ? 1 : 0,
              sign: signVote,
              signConfidence:
                isSigned &&
                signVote !== 0 &&
                hasVerifiedSignDistribution &&
                bootstrapSignReference !== null
                  ? bootstrapSignConfidence
                  : null,
              signCoverage:
                isSigned && hasVerifiedSignDistribution
                  ? bootstrapSignCoverage
                  : 0,
            });
          }

          index = tieEnd;
        }
      });

      next[algorithmId] = rows.sort(
        (a, b) => b.confidence - a.confidence || b.score - a.score
      );
    });

    return next;
  }, [
    algorithmMetaMap,
    algorithmResults,
    candidateRegulatorIds,
    candidateTargetIds,
    completedAlgorithmIds,
    selectedResultScopeId,
  ]);

  const algorithmEdgeRows = useMemo(() => {
    const next: Record<string, AggregatedEdge[]> = {};

    const meetsConfidenceFilters = (edge: AggregatedEdge) => {
      const meetsDirectionConfidence =
        directionConfidenceThreshold <= 0 ||
        (edge.directionConfidence !== null &&
          edge.directionConfidence >= directionConfidenceThreshold);
      const meetsSignConfidence =
        signConfidenceThreshold <= 0 ||
        (edge.signConfidence !== null && edge.signConfidence >= signConfidenceThreshold);

      return (
        edge.score >= evidenceThreshold &&
        edge.confidence >= confidenceThreshold &&
        meetsDirectionConfidence &&
        meetsSignConfidence
      );
    };

    completedAlgorithmIds.forEach((algorithmId) => {
      next[algorithmId] = (standardizedAlgorithmEdgeRows[algorithmId] ?? [])
        .filter(meetsConfidenceFilters);
    });

    return next;
  }, [
    completedAlgorithmIds,
    evidenceThreshold,
    confidenceThreshold,
    directionConfidenceThreshold,
    signConfidenceThreshold,
    standardizedAlgorithmEdgeRows,
  ]);

  const displayAlgorithmEdgeRows = useMemo(() => {
    const next: Record<string, AggregatedEdge[]> = {};
    const candidateRegulatorSet = new Set(candidateRegulatorIds);

    const getPairOrientation = (source: string, target: string) => {
      const sourceIsRegulator = candidateRegulatorSet.has(source);
      const targetIsRegulator = candidateRegulatorSet.has(target);

      if (sourceIsRegulator && !targetIsRegulator) {
        return { source, target };
      }

      if (targetIsRegulator && !sourceIsRegulator) {
        return { source: target, target: source };
      }

      return source.localeCompare(target) <= 0
        ? { source, target }
        : { source: target, target: source };
    };

    const isStrongerDisplayEdge = (
      candidate: AggregatedEdge,
      current: AggregatedEdge
    ) => {
      if (candidate.confidence !== current.confidence) {
        return candidate.confidence > current.confidence;
      }
      if (candidate.score !== current.score) {
        return candidate.score > current.score;
      }
      return candidate.rank < current.rank;
    };

    completedAlgorithmIds.forEach((algorithmId) => {
      const rows = algorithmEdgeRows[algorithmId] ?? [];
      const algorithmMeta = algorithmMetaMap.get(algorithmId);

      if (algorithmMeta?.directed ?? true) {
        next[algorithmId] = rows;
        return;
      }

      const rowByPair = new Map<string, AggregatedEdge>();

      rows.forEach((edge) => {
        const pair = getPairOrientation(edge.source, edge.target);
        const pairKey = edgeKeyFor(pair.source, pair.target);
        const displayEdge: AggregatedEdge = {
          ...edge,
          key: `${algorithmId}-${pair.source}-${pair.target}`,
          source: pair.source,
          target: pair.target,
          direction: 0,
          directionConfidence: null,
          directionCoverage: 0,
        };
        const current = rowByPair.get(pairKey);

        if (!current || isStrongerDisplayEdge(displayEdge, current)) {
          rowByPair.set(pairKey, displayEdge);
        }
      });

      next[algorithmId] = Array.from(rowByPair.values())
        .sort((a, b) => b.confidence - a.confidence || b.score - a.score);
    });

    return next;
  }, [
    algorithmEdgeRows,
    algorithmMetaMap,
    candidateRegulatorIds,
    completedAlgorithmIds,
  ]);

  const consensusCandidateRows = useMemo(() => {
    if (activeAlgorithmIds.length < 2) return [];

    const sumAlpha = Math.max(activeAlgorithmIds.length, 1);
    const candidateRegulatorSet = new Set(candidateRegulatorIds);
    const rowsByAlgorithm = new Map<string, Map<string, AggregatedEdge>>();

    activeAlgorithmIds.forEach((algorithmId) => {
      rowsByAlgorithm.set(
        algorithmId,
        new Map(
          (standardizedAlgorithmEdgeRows[algorithmId] ?? []).map((edge) => [
            edgeKeyFor(edge.source, edge.target),
            edge,
          ])
        )
      );
    });

    const getPairOrientation = (source: string, target: string) => {
      const sourceIsRegulator = candidateRegulatorSet.has(source);
      const targetIsRegulator = candidateRegulatorSet.has(target);

      if (sourceIsRegulator && !targetIsRegulator) {
        return { source, target };
      }

      if (targetIsRegulator && !sourceIsRegulator) {
        return { source: target, target: source };
      }

      return source.localeCompare(target) <= 0
        ? { source, target }
        : { source: target, target: source };
    };

    const getPairKey = (source: string, target: string) => {
      const pair = getPairOrientation(source, target);
      return edgeKeyFor(pair.source, pair.target);
    };

    type MethodEvidence = {
      evidence: number;
      directionVote: -1 | 0 | 1;
      signVote: -1 | 0 | 1;
      bootstrapPositiveProbability: number | null;
      bootstrapSignCoverage: number | null;
      rawScore: number | undefined;
      bootstrapConfidence: number | null;
      bootstrapVerified: boolean;
      bootstrapSelectedRuns?: number;
      bootstrapRunCount?: number;
      evidenceCiLower?: number | null;
      evidenceCiUpper?: number | null;
      isSupported: boolean;
    };

    type ConsensusAccumulator = {
      source: string;
      target: string;
      totalEvidence: number;
      directionVote: number;
      directionDenominator: number;
      directionCoverageEvidence: number;
      aggregateSignVote: number;
      bootstrapPositiveEvidence: number;
      bootstrapSignEvidence: number;
      supportingAlgorithms: string[];
      perAlgorithmScores: Record<string, number>;
      perAlgorithmConfidences: Record<string, number>;
      perAlgorithmRawScores: Record<string, number>;
      perAlgorithmSigns: Record<string, -1 | 0 | 1>;
      perAlgorithmBootstrapVerified: Record<string, boolean>;
      perAlgorithmBootstrapSelectedRuns: Record<string, number>;
      perAlgorithmBootstrapRunCounts: Record<string, number>;
      perAlgorithmEvidenceCiLower: Record<string, number>;
      perAlgorithmEvidenceCiUpper: Record<string, number>;
      perAlgorithmBootstrapPositiveProbability: Record<string, number>;
      perAlgorithmBootstrapSignCoverage: Record<string, number>;
      perAlgorithmBootstrapSignedSelectedRuns: Record<string, number>;
      perAlgorithmBootstrapSignAgreeingRuns: Record<string, number>;
      perAlgorithmBootstrapSignReferences: Record<
        string,
        "full_data" | "bootstrap_mean"
      >;
    };

    const buckets = new Map<string, ConsensusAccumulator>();

    const allPairKeys = new Set<string>();

    activeAlgorithmIds.forEach((algorithmId) => {
      (standardizedAlgorithmEdgeRows[algorithmId] ?? []).forEach((edge) => {
        allPairKeys.add(getPairKey(edge.source, edge.target));
      });
    });

    allPairKeys.forEach((pairKey) => {
      const [baseSource, baseTarget] = pairKey.split("|||");
      if (!baseSource || !baseTarget) return;

      const accumulator: ConsensusAccumulator = {
        source: baseSource,
        target: baseTarget,
        totalEvidence: 0,
        directionVote: 0,
        directionDenominator: 0,
        directionCoverageEvidence: 0,
        aggregateSignVote: 0,
        bootstrapPositiveEvidence: 0,
        bootstrapSignEvidence: 0,
        supportingAlgorithms: [],
        perAlgorithmScores: {},
        perAlgorithmConfidences: {},
        perAlgorithmRawScores: {},
        perAlgorithmSigns: {},
        perAlgorithmBootstrapVerified: {},
        perAlgorithmBootstrapSelectedRuns: {},
        perAlgorithmBootstrapRunCounts: {},
        perAlgorithmEvidenceCiLower: {},
        perAlgorithmEvidenceCiUpper: {},
        perAlgorithmBootstrapPositiveProbability: {},
        perAlgorithmBootstrapSignCoverage: {},
        perAlgorithmBootstrapSignedSelectedRuns: {},
        perAlgorithmBootstrapSignAgreeingRuns: {},
        perAlgorithmBootstrapSignReferences: {},
      };

      activeAlgorithmIds.forEach((algorithmId) => {
        const algorithmMeta = algorithmMetaMap.get(algorithmId);
        const isDirected = algorithmMeta?.directed ?? true;
        const isSigned = algorithmMeta?.signed ?? false;
        const rowsForAlgorithm = rowsByAlgorithm.get(algorithmId);
        const forward = rowsForAlgorithm?.get(edgeKeyFor(baseSource, baseTarget));
        const reverse = rowsForAlgorithm?.get(edgeKeyFor(baseTarget, baseSource));

        const forwardEvidence =
          forward?.perAlgorithmScores[algorithmId] ?? forward?.confidence ?? 0;
        const reverseEvidence =
          reverse?.perAlgorithmScores[algorithmId] ?? reverse?.confidence ?? 0;
        const directionEvidence = forwardEvidence + reverseEvidence;

        let methodEvidence: MethodEvidence | null = null;

        if (forwardEvidence > 0 || reverseEvidence > 0) {
          if (forwardEvidence >= reverseEvidence) {
            methodEvidence = {
              evidence: forwardEvidence,
              directionVote:
                isDirected && forwardEvidence !== reverseEvidence ? 1 : 0,
              signVote: isSigned
                ? forward?.perAlgorithmSigns?.[algorithmId] ?? 0
                : 0,
              bootstrapPositiveProbability:
                forward?.bootstrapPositiveProbability ?? null,
              bootstrapSignCoverage:
                forward?.bootstrapSignCoverage ?? null,
              rawScore: forward?.perAlgorithmRawScores?.[algorithmId],
              bootstrapConfidence:
                forward?.perAlgorithmConfidences?.[algorithmId] ?? null,
              bootstrapVerified: forward?.bootstrapVerified === true,
              bootstrapSelectedRuns: forward?.bootstrapSelectedRuns,
              bootstrapRunCount: forward?.bootstrapRunCount,
              evidenceCiLower: forward?.evidenceCiLower,
              evidenceCiUpper: forward?.evidenceCiUpper,
              isSupported: forward?.supportingAlgorithms.includes(algorithmId) ?? false,
            };
          } else {
            methodEvidence = {
              evidence: reverseEvidence,
              directionVote: isDirected ? -1 : 0,
              signVote: isSigned
                ? reverse?.perAlgorithmSigns?.[algorithmId] ?? 0
                : 0,
              bootstrapPositiveProbability:
                reverse?.bootstrapPositiveProbability ?? null,
              bootstrapSignCoverage:
                reverse?.bootstrapSignCoverage ?? null,
              rawScore: reverse?.perAlgorithmRawScores?.[algorithmId],
              bootstrapConfidence:
                reverse?.perAlgorithmConfidences?.[algorithmId] ?? null,
              bootstrapVerified: reverse?.bootstrapVerified === true,
              bootstrapSelectedRuns: reverse?.bootstrapSelectedRuns,
              bootstrapRunCount: reverse?.bootstrapRunCount,
              evidenceCiLower: reverse?.evidenceCiLower,
              evidenceCiUpper: reverse?.evidenceCiUpper,
              isSupported: reverse?.supportingAlgorithms.includes(algorithmId) ?? false,
            };
          }
        }

        if (!methodEvidence) {
          accumulator.perAlgorithmScores[algorithmId] = 0;
          accumulator.perAlgorithmSigns[algorithmId] = 0;
          return;
        }

        accumulator.totalEvidence += methodEvidence.evidence;
        accumulator.perAlgorithmScores[algorithmId] = methodEvidence.evidence;
        accumulator.perAlgorithmSigns[algorithmId] = methodEvidence.signVote;
        accumulator.perAlgorithmBootstrapVerified[algorithmId] =
          methodEvidence.bootstrapVerified;
        if (methodEvidence.bootstrapSelectedRuns !== undefined) {
          accumulator.perAlgorithmBootstrapSelectedRuns[algorithmId] =
            methodEvidence.bootstrapSelectedRuns;
        }
        if (methodEvidence.bootstrapRunCount !== undefined) {
          accumulator.perAlgorithmBootstrapRunCounts[algorithmId] =
            methodEvidence.bootstrapRunCount;
        }
        if (methodEvidence.evidenceCiLower !== null &&
            methodEvidence.evidenceCiLower !== undefined) {
          accumulator.perAlgorithmEvidenceCiLower[algorithmId] =
            methodEvidence.evidenceCiLower;
        }
        if (methodEvidence.evidenceCiUpper !== null &&
            methodEvidence.evidenceCiUpper !== undefined) {
          accumulator.perAlgorithmEvidenceCiUpper[algorithmId] =
            methodEvidence.evidenceCiUpper;
        }
        const chosenEdge =
          forwardEvidence >= reverseEvidence ? forward : reverse;
        if (methodEvidence.bootstrapPositiveProbability !== null) {
          accumulator.perAlgorithmBootstrapPositiveProbability[algorithmId] =
            methodEvidence.bootstrapPositiveProbability;
        }
        if (methodEvidence.bootstrapSignCoverage !== null) {
          accumulator.perAlgorithmBootstrapSignCoverage[algorithmId] =
            methodEvidence.bootstrapSignCoverage;
        }
        if (chosenEdge?.bootstrapSignedSelectedRuns !== undefined) {
          accumulator.perAlgorithmBootstrapSignedSelectedRuns[algorithmId] =
            chosenEdge.bootstrapSignedSelectedRuns;
        }
        if (chosenEdge?.bootstrapSignAgreeingRuns !== undefined) {
          accumulator.perAlgorithmBootstrapSignAgreeingRuns[algorithmId] =
            chosenEdge.bootstrapSignAgreeingRuns;
        }
        if (chosenEdge?.bootstrapSignReference) {
          accumulator.perAlgorithmBootstrapSignReferences[algorithmId] =
            chosenEdge.bootstrapSignReference;
        }

        if (methodEvidence.bootstrapConfidence !== null) {
          accumulator.perAlgorithmConfidences[algorithmId] =
            methodEvidence.bootstrapConfidence;
        }

        if (methodEvidence.rawScore !== undefined) {
          accumulator.perAlgorithmRawScores[algorithmId] = methodEvidence.rawScore;
        }

        if (methodEvidence.isSupported) {
          accumulator.supportingAlgorithms.push(algorithmId);
        }

        if (isDirected && directionEvidence > 0) {
          accumulator.directionVote += forwardEvidence - reverseEvidence;
          accumulator.directionDenominator += directionEvidence;
          accumulator.directionCoverageEvidence += methodEvidence.evidence;
        }

        if (isSigned && methodEvidence.signVote !== 0) {
          accumulator.aggregateSignVote +=
            methodEvidence.evidence * methodEvidence.signVote;
        }

        if (
          isSigned &&
          methodEvidence.bootstrapVerified &&
          methodEvidence.bootstrapPositiveProbability !== null &&
          methodEvidence.bootstrapSignCoverage !== null
        ) {
          const signedEvidence =
            methodEvidence.evidence * methodEvidence.bootstrapSignCoverage;
          accumulator.bootstrapPositiveEvidence +=
            signedEvidence * methodEvidence.bootstrapPositiveProbability;
          accumulator.bootstrapSignEvidence += signedEvidence;
        }
      });

      buckets.set(pairKey, accumulator);
    });

    const sortedRows = Array.from(buckets.entries())
      .map(([key, edge]) => {
        const edgeEvidence = clamp(edge.totalEvidence / sumAlpha, 0, 1);
        const bootstrapConfidence = consensusConfidence(
          activeAlgorithmIds,
          edge.perAlgorithmConfidences,
        );
        const singleSupportingAlgorithm =
          edge.supportingAlgorithms.length === 1
            ? edge.supportingAlgorithms[0]
            : null;
        const bootstrapVerified =
          edge.supportingAlgorithms.length > 0 &&
          edge.supportingAlgorithms.every(
            (algorithmId) =>
              edge.perAlgorithmBootstrapVerified[algorithmId] === true,
          );
        const direction = signOf(edge.directionVote);
        const directionConfidence =
          edge.directionDenominator > 0
            ? clamp(Math.abs(edge.directionVote) / edge.directionDenominator, 0, 1)
            : null;
        const directionCoverage =
          edge.totalEvidence > 0 ? edge.directionCoverageEvidence / edge.totalEvidence : 0;
        const sign = signOf(edge.aggregateSignVote);
        const bootstrapPositiveProbability =
          edge.bootstrapSignEvidence > 0
            ? clamp(
                edge.bootstrapPositiveEvidence / edge.bootstrapSignEvidence,
                0,
                1,
              )
            : null;
        const signConfidence =
          sign !== 0 && bootstrapPositiveProbability !== null
            ? sign > 0
              ? bootstrapPositiveProbability
              : 1 - bootstrapPositiveProbability
            : null;
        const signCoverage =
          edge.totalEvidence > 0
            ? clamp(edge.bootstrapSignEvidence / edge.totalEvidence, 0, 1)
            : 0;
        const displaySource = direction === -1 ? edge.target : edge.source;
        const displayTarget = direction === -1 ? edge.source : edge.target;

        activeAlgorithmIds.forEach((algorithmId) => {
          if (edge.perAlgorithmScores[algorithmId] === undefined) {
            edge.perAlgorithmScores[algorithmId] = 0;
          }
        });

        return {
          key,
          source: displaySource,
          target: displayTarget,
          score: edgeEvidence,
          confidence: clamp(bootstrapConfidence, 0, 1),
          bootstrapVerified,
          bootstrapSelectedRuns: singleSupportingAlgorithm
            ? edge.perAlgorithmBootstrapSelectedRuns[singleSupportingAlgorithm]
            : undefined,
          bootstrapRunCount: singleSupportingAlgorithm
            ? edge.perAlgorithmBootstrapRunCounts[singleSupportingAlgorithm]
            : undefined,
          evidenceCiLower: singleSupportingAlgorithm
            ? edge.perAlgorithmEvidenceCiLower[singleSupportingAlgorithm] ?? null
            : null,
          evidenceCiUpper: singleSupportingAlgorithm
            ? edge.perAlgorithmEvidenceCiUpper[singleSupportingAlgorithm] ?? null
            : null,
          bootstrapSignConfidence: signConfidence,
          bootstrapSignCoverage: signCoverage,
          bootstrapPositiveProbability,
          bootstrapNegativeProbability:
            bootstrapPositiveProbability === null
              ? null
              : 1 - bootstrapPositiveProbability,
          bootstrapSignedSelectedRuns: singleSupportingAlgorithm
            ? edge.perAlgorithmBootstrapSignedSelectedRuns[
                singleSupportingAlgorithm
              ]
            : undefined,
          bootstrapSignAgreeingRuns: singleSupportingAlgorithm
            ? edge.perAlgorithmBootstrapSignAgreeingRuns[
                singleSupportingAlgorithm
              ]
            : undefined,
          bootstrapSignReference: singleSupportingAlgorithm
            ? edge.perAlgorithmBootstrapSignReferences[
                singleSupportingAlgorithm
              ] ?? null
            : null,
          count: edge.supportingAlgorithms.length,
          rank: 0,
          supportingAlgorithms: [...edge.supportingAlgorithms].sort(),
          perAlgorithmScores: edge.perAlgorithmScores,
          perAlgorithmConfidences: edge.perAlgorithmConfidences,
          perAlgorithmRawScores: edge.perAlgorithmRawScores,
          perAlgorithmSigns: edge.perAlgorithmSigns,
          direction: direction === 0 ? 0 : 1,
          directionConfidence,
          directionCoverage,
          sign,
          signConfidence,
          signCoverage,
        } satisfies AggregatedEdge;
      })
      .filter((edge) => edge.score > 0 || edge.confidence > 0)
      .sort((a, b) => b.confidence - a.confidence || b.score - a.score);

    return assignAverageRanks(
      sortedRows,
      (first, second) =>
        first.confidence === second.confidence && first.score === second.score
    );
  }, [
    activeAlgorithmIds,
    algorithmMetaMap,
    candidateRegulatorIds,
    standardizedAlgorithmEdgeRows,
  ]);

  const consensusRows = useMemo(() => {
    return consensusCandidateRows.filter(
      (edge) =>
        edge.confidence >= confidenceThreshold &&
        edge.score >= evidenceThreshold &&
        edge.count >= consensusThreshold &&
        (directionConfidenceThreshold <= 0 ||
          (edge.directionConfidence !== null &&
            edge.directionConfidence >= directionConfidenceThreshold)) &&
        (signConfidenceThreshold <= 0 ||
          (edge.signConfidence !== null &&
            edge.signConfidence >= signConfidenceThreshold))
    );
  }, [
    consensusCandidateRows,
    evidenceThreshold,
    confidenceThreshold,
    consensusThreshold,
    directionConfidenceThreshold,
    signConfidenceThreshold,
  ]);

  const uncappedActiveEdges = useMemo(() => {
    if (activeAlgorithmIds.length >= 2) return consensusRows;
    if (activeAlgorithmIds.length === 1) {
      return displayAlgorithmEdgeRows[activeAlgorithmIds[0]] ?? [];
    }
    return [];
  }, [activeAlgorithmIds, consensusRows, displayAlgorithmEdgeRows]);

  const activeEdges = uncappedActiveEdges;

  // First open: seed the result filters from each project's own edge
  // distribution so the network opens on a small, legible set of the strongest
  // edges (a size budget, not a fixed cut) instead of a hairball or a blank canvas.
  // Runs once per project, before the user touches any filter; afterwards their
  // adjustments are respected even when they filter everything out. Demo projects
  // keep their own curated defaults.
  useEffect(() => {
    if (isDemoProject || !projectId) return;
    if (seededProjectIdRef.current === projectId) return;
    if (activeAlgorithmIds.length === 0) return;

    const isConsensusView = activeAlgorithmIds.length >= 2;
    const candidatePool = isConsensusView
      ? consensusCandidateRows
      : standardizedAlgorithmEdgeRows[activeAlgorithmIds[0]] ?? [];

    // Wait until this project's edges have actually loaded before seeding --
    // all of them: a partial load averages consensus evidence over missing
    // methods and would seed a threshold far too low.
    if (candidatePool.length === 0 || isPreparingFinishedResults) return;

    // The reader's own settings from an earlier visit win over the automatic cut.
    const stored = readResultSettings(projectId);
    if (stored) {
      setEvidenceThreshold(stored.evidence);
      setConfidenceThreshold(stored.confidence);
      setDirectionConfidenceThreshold(stored.direction);
      setSignConfidenceThreshold(stored.sign);
      setConsensusThreshold(stored.consensus);
      setHasTouchedConsensusThreshold(true);
      seededProjectIdRef.current = projectId;
      return;
    }

    // Otherwise open at the fixed evidence default.

    // Evidence alone drives the initial count; relax the other axes so they
    // don't undercut it. The panel then honestly reflects what is shown.
    setEvidenceThreshold(DEFAULT_EVIDENCE_THRESHOLD);
    setConfidenceThreshold(0);
    setDirectionConfidenceThreshold(0);
    setSignConfidenceThreshold(0);
    setConsensusThreshold(1);
    seededProjectIdRef.current = projectId;
  }, [
    isDemoProject,
    projectId,
    activeAlgorithmIds,
    consensusCandidateRows,
    standardizedAlgorithmEdgeRows,
    isPreparingFinishedResults,
  ]);

  useEffect(() => {
    if (isDemoProject || !projectId || !touchedResultSettingsRef.current) return;
    writeResultSettings(projectId, {
      evidence: evidenceThreshold, confidence: confidenceThreshold, direction: directionConfidenceThreshold,
      sign: signConfidenceThreshold, consensus: consensusThreshold,
    });
  }, [isDemoProject, projectId, evidenceThreshold, confidenceThreshold, directionConfidenceThreshold, signConfidenceThreshold, consensusThreshold]);

  const coordinateSpecies = isDemoProject ? "human" : project?.preprocessing?.dataset_species ?? project?.dataset_species ?? metadata?.preprocessing?.dataset_species;
  const genomeReference = useMemo(() => {
    for (const id of activeAlgorithmIds) {
      const reference = referenceForProject(algorithmResults[id]?.genome_reference, coordinateSpecies);
      if (reference) return reference;
    }
    return null;
  }, [activeAlgorithmIds, algorithmResults, coordinateSpecies]);

  const geneCoordinateMap = useMemo(() => {
    const coordinates = new Map<string, GeneCoordinateInfo>();

    activeAlgorithmIds.forEach((algorithmId) => {
      const resultCoordinates = algorithmResults[algorithmId]?.gene_coordinates ?? {};

      Object.entries(resultCoordinates).forEach(([geneName, coordinate]) => {
        if (!coordinates.has(geneName) && coordinateMatchesReference(coordinate, genomeReference)) {
          coordinates.set(geneName, coordinate);
        }
      });
    });

    return coordinates;
  }, [activeAlgorithmIds, algorithmResults, genomeReference]);

  const deferredTableSearch = useDeferredValue(tableSearch);
  const filteredNetworkEdges = useMemo(() => {
    const query = deferredTableSearch.trim().toLowerCase();
    if (!query && !isolatedGene) return activeEdges;

    return activeEdges.filter((edge) => {
      const matchesSearch =
        !query ||
        edge.source.toLowerCase().includes(query) ||
        edge.target.toLowerCase().includes(query);

      const matchesIsolation =
        !isolatedGene || edge.source === isolatedGene || edge.target === isolatedGene;

      return matchesSearch && matchesIsolation;
    });
  }, [activeEdges, isolatedGene, deferredTableSearch]);

  const rankedNodes = useMemo(() => {
    const nodes = new Map<string, NodeInfo>();
    const targetSets = new Map<string, Set<string>>();
    const regulatorSets = new Map<string, Set<string>>();

    activeEdges.forEach((edge) => {
      if (!nodes.has(edge.source)) {
        const coordinate = geneCoordinateMap.get(edge.source) ?? null;

        nodes.set(edge.source, {
          id: edge.source,
          inDegree: 0,
          outDegree: 0,
          degree: 0,
          isTF: visualTFGeneIds.has(edge.source.toUpperCase()),
          topRegulators: [],
          topTargets: [],
          coordinate_species: coordinate?.coordinate_species ?? null,
          coordinate_assembly: coordinate?.coordinate_assembly ?? null,
          chromosome: coordinate?.chromosome ?? null,
          start: coordinate?.start ?? null,
          end: coordinate?.end ?? null,
          strand: coordinate?.strand ?? null,
          gene_type: coordinate?.gene_type ?? null,
          gene_id: coordinate?.gene_id ?? null,
        });
        targetSets.set(edge.source, new Set());
        regulatorSets.set(edge.source, new Set());
      }

      if (!nodes.has(edge.target)) {
        const coordinate = geneCoordinateMap.get(edge.target) ?? null;

        nodes.set(edge.target, {
          id: edge.target,
          inDegree: 0,
          outDegree: 0,
          degree: 0,
          isTF: visualTFGeneIds.has(edge.target.toUpperCase()),
          topRegulators: [],
          topTargets: [],
          coordinate_species: coordinate?.coordinate_species ?? null,
          coordinate_assembly: coordinate?.coordinate_assembly ?? null,
          chromosome: coordinate?.chromosome ?? null,
          start: coordinate?.start ?? null,
          end: coordinate?.end ?? null,
          strand: coordinate?.strand ?? null,
          gene_type: coordinate?.gene_type ?? null,
          gene_id: coordinate?.gene_id ?? null,
        });
        targetSets.set(edge.target, new Set());
        regulatorSets.set(edge.target, new Set());
      }

      const source = nodes.get(edge.source)!;
      const target = nodes.get(edge.target)!;

      source.outDegree += 1;
      source.degree += 1;
      target.inDegree += 1;
      target.degree += 1;

      const sTargets = targetSets.get(edge.source)!;
      if (!sTargets.has(edge.target)) {
        sTargets.add(edge.target);
        source.topTargets.push(edge.target);
      }
      const tRegs = regulatorSets.get(edge.target)!;
      if (!tRegs.has(edge.source)) {
        tRegs.add(edge.source);
        target.topRegulators.push(edge.source);
      }
    });

    return Array.from(nodes.values()).sort((a, b) => b.degree - a.degree);
  }, [activeEdges, geneCoordinateMap, visualTFGeneIds]);

  const networkNodes = useMemo(() => {
    if (filteredNetworkEdges === activeEdges) return rankedNodes;
    const visibleNodeIds = new Set<string>();

    filteredNetworkEdges.forEach((edge) => {
      visibleNodeIds.add(edge.source);
      visibleNodeIds.add(edge.target);
    });

    return rankedNodes.filter(node => visibleNodeIds.has(node.id));
  }, [activeEdges, filteredNetworkEdges, rankedNodes]);

  const selectedNode = useMemo(
    () => networkNodes.find((node) => node.id === selectedGene) ?? null,
    [networkNodes, selectedGene]
  );

  const resultsAvailabilityNotice = useMemo(() => {
    if (isPreparingFinishedResults) {
      return null;
    }

    if (completedResultsError && loadedCompletedAlgorithmCount === 0) {
      return {
        title: "Saved results couldn't be loaded",
        description: completedResultsError,
        canRetry: true,
      };
    }

    if (completedAlgorithmIds.length === 0) {
      return {
        title: "No completed algorithm results yet",
        description:
          "The network and comparison tools will appear after the first algorithm finishes successfully.",
        canRetry: false,
      };
    }

    if (activeAlgorithmIds.length === 0) {
      return {
        title: "No algorithms selected",
        description:
          "Select at least one completed algorithm to explore its network and ranked edges.",
        canRetry: false,
      };
    }

    return null;
  }, [
    activeAlgorithmIds.length,
    completedAlgorithmIds.length,
    completedResultsError,
    isPreparingFinishedResults,
    loadedCompletedAlgorithmCount,
  ]);

  const requestAlgorithmAction = (
    type: "stop" | "rerun",
    task: { algorithmId: string; algorithmName: string }
  ) => {
    if (!latestJob || !projectId || isReadOnly) return;
    if (algorithmActionCloseTimeoutRef.current) {
      window.clearTimeout(algorithmActionCloseTimeoutRef.current);
      algorithmActionCloseTimeoutRef.current = null;
    }

    setIsAlgorithmActionModalClosing(false);
    setAlgorithmActionError("");
    setPendingAlgorithmAction({
      type,
      algorithmId: task.algorithmId,
      algorithmName: task.algorithmName,
    });
  };

  const finishAlgorithmActionModal = () => {
    setIsAlgorithmActionModalClosing(true);
    algorithmActionCloseTimeoutRef.current = window.setTimeout(() => {
      setPendingAlgorithmAction(null);
      setIsAlgorithmActionModalClosing(false);
      algorithmActionCloseTimeoutRef.current = null;
    }, MODAL_EXIT_MS);
  };

  const closeAlgorithmActionModal = () => {
    if (isAlgorithmActionSubmitting || isAlgorithmActionModalClosing) return;
    finishAlgorithmActionModal();
  };
  useEscapeKey(Boolean(pendingAlgorithmAction), closeAlgorithmActionModal);

  const confirmAlgorithmAction = async () => {
    if (!pendingAlgorithmAction || !latestJob || !projectId) return;

    const jobId = latestJob.job_id;
    const { algorithmId, type } = pendingAlgorithmAction;

    if (type === "stop") {
      const action = pendingAlgorithmAction;
      const previousJob = latestJob;

      setAlgorithmActionError("");
      setBackgroundActionError("");
      setLatestJob((currentJob) =>
        markJobTasksStopping(
          currentJob,
          (taskAlgorithmId) => taskAlgorithmId === algorithmId,
        ),
      );
      clearCachedResults(projectId);
      finishAlgorithmActionModal();

      void (async () => {
        try {
          const response = await apiFetch(
            `${API_BASE}/projects/${projectId}/jobs/${jobId}/tasks/${algorithmId}/stop`,
            { method: "POST", keepalive: true },
          );
          const payload = await response.json().catch(() => null) as {
            detail?: string;
            latest_job?: ProjectJob;
          } | null;

          if (!response.ok) {
            throw new Error(
              payload?.detail || `The server returned HTTP ${response.status}.`,
            );
          }

          if (payload?.latest_job) {
            setLatestJob(payload.latest_job);
          }
        } catch (actionError) {
          setLatestJob(previousJob);
          setBackgroundActionError(
            actionError instanceof Error && actionError.message
              ? `Could not stop ${action.algorithmName}: ${actionError.message}`
              : `Could not stop ${action.algorithmName}. Please try again.`,
          );
          void refreshProjectData();
        }
      })();
      return;
    }

    setIsAlgorithmActionSubmitting(true);
    setAlgorithmActionError("");
    let succeeded = false;

    try {
      const response = await apiFetch(
        `${API_BASE}/projects/${projectId}/jobs/${jobId}/tasks/${algorithmId}/rerun`,
        { method: "POST" }
      );

      const payload = await response.json().catch(() => null) as {
        detail?: string;
        latest_job?: ProjectJob;
      } | null;
      if (!response.ok) {
        throw new Error(
          payload?.detail || `The server returned HTTP ${response.status}.`,
        );
      }

      // A stop/rerun changes this project's results, so drop any cached edges
      // for it — the next visit must reload fresh.
      if (projectId) clearCachedResults(projectId);
      if (payload?.latest_job) {
        setLatestJob(payload.latest_job);
      }
      void refreshProjectData();
      succeeded = true;
    } catch (actionError) {
      setAlgorithmActionError(
        actionError instanceof Error && actionError.message
          ? actionError.message
          : "The algorithm action failed. Please try again.",
      );
    } finally {
      setIsAlgorithmActionSubmitting(false);
      if (succeeded) finishAlgorithmActionModal();
    }
  };

  const closeStopProjectModal = () => {
    if (isStoppingProject) return;
    setIsStopProjectModalClosing(true);
    if (stopProjectCloseTimeoutRef.current) {
      window.clearTimeout(stopProjectCloseTimeoutRef.current);
    }
    stopProjectCloseTimeoutRef.current = window.setTimeout(() => {
      setIsStopProjectModalOpen(false);
      setIsStopProjectModalClosing(false);
      stopProjectCloseTimeoutRef.current = null;
    }, MODAL_EXIT_MS);
  };

  const confirmStopProject = () => {
    if (!projectId || isReadOnly) return;

    const previousJob = latestJob;
    setIsStoppingProject(true);
    setStopProjectError("");
    setBackgroundActionError("");
    setLatestJob((currentJob) =>
      markJobTasksStopping(currentJob, () => true),
    );
    clearCachedResults(projectId);
    setIsStopProjectModalClosing(true);

    if (stopProjectCloseTimeoutRef.current) {
      window.clearTimeout(stopProjectCloseTimeoutRef.current);
    }
    stopProjectCloseTimeoutRef.current = window.setTimeout(() => {
      setIsStopProjectModalOpen(false);
      setIsStopProjectModalClosing(false);
      stopProjectCloseTimeoutRef.current = null;
    }, MODAL_EXIT_MS);

    void (async () => {
      try {
        const response = await apiFetch(`${API_BASE}/projects/${projectId}/stop`, {
          method: "POST",
          keepalive: true,
        });
        const payload = await response.json().catch(() => null) as {
          detail?: string;
          latest_job?: ProjectJob;
        } | null;

        if (!response.ok) {
          throw new Error(
            payload?.detail || `The server returned HTTP ${response.status}.`,
          );
        }

        if (payload?.latest_job) {
          setLatestJob(payload.latest_job);
        }
      } catch (stopError) {
        setLatestJob(previousJob);
        setBackgroundActionError(
          stopError instanceof Error && stopError.message
            ? `Could not stop the analysis: ${stopError.message}`
            : "The analysis could not be stopped. Please try again.",
        );
        void refreshProjectData();
      } finally {
        setIsStoppingProject(false);
      }
    })();
  };

  const hasStoppableTasks = allJobTasks.some(
    (task) => task.status === "Running" || task.status === "Queued",
  );
  const stopRunningCount = allJobTasks.filter(
    (task) => task.status === "Running" || task.status === "Stopping",
  ).length;
  const stopQueuedCount = allJobTasks.filter(
    (task) => task.status === "Queued",
  ).length;

  const handleExportCircosPng = useCallback(
    async (svgElement: SVGSVGElement) => {
      const activeViewLabel =
        activeAlgorithmIds.length >= 2 ? "consensus" : activeAlgorithmIds[0] ?? "network";
      const isolatedLabel = isolatedGene ? `isolated-${isolatedGene}` : "full-view";
      const baseFilename = `${projectId ?? "project"}-${activeViewLabel}-circos-${isolatedLabel}-filtered`;
      const { width, height, viewBox } = getSvgExportSize(svgElement);
      const clonedSvg = svgElement.cloneNode(true) as SVGSVGElement;

      inlineSvgComputedStyles(svgElement, clonedSvg);

      clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      clonedSvg.setAttribute("viewBox", viewBox);
      const exportSize = appendNetworkExportLegend(
        clonedSvg,
        width,
        height,
        "circos",
      );

      const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      background.setAttribute("x", "0");
      background.setAttribute("y", "0");
      background.setAttribute("width", String(exportSize.width));
      background.setAttribute("height", String(exportSize.height));
      background.setAttribute("fill", "#f7fafc");
      clonedSvg.insertBefore(background, clonedSvg.firstChild);

      const serializedSvg = new XMLSerializer().serializeToString(clonedSvg);
      const svgBlob = new Blob([serializedSvg], {
        type: "image/svg+xml;charset=utf-8",
      });
      const objectUrl = URL.createObjectURL(svgBlob);

      try {
        const image = new Image();
        const imageLoad = new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("Could not render Circos SVG export."));
        });

        image.src = objectUrl;
        await imageLoad;

        const scale = 3;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(exportSize.width * scale));
        canvas.height = Math.max(1, Math.round(exportSize.height * scale));

        const context = canvas.getContext("2d");
        if (!context) return;

        context.fillStyle = "#f7fafc";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        const link = document.createElement("a");
        link.href = canvas.toDataURL("image/png");
        link.download = `${baseFilename}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    },
    [activeAlgorithmIds, isolatedGene, projectId]
  );

  const handleExportNetwork = useCallback(
    async (format: "png" | "svg", context: NetworkFigureContext) => {
      const cy = networkGraphRef.current;
      if (!cy) throw new Error("The network is still loading. Please try again.");
      const view = activeAlgorithmIds.length >= 2 ? "consensus" : activeAlgorithmIds[0] ?? "network";
      await exportNetworkFigure(cy, format, `${projectId ?? "project"}-${view}-${networkLayout}`, context);
    },
    [activeAlgorithmIds, networkLayout, projectId]
  );

useEffect(() => {
  const maxConsensusValue = Math.max(activeAlgorithmIds.length, 1);
  const defaultConsensusValue = Math.max(1, Math.floor(maxConsensusValue / 2));

  setConsensusThreshold((current) => {
    // Non-demo projects get their initial consensus value from the edge-seeding
    // effect above; here we only keep it in range as the algorithm set changes.
    if (!isDemoProject) {
      return clamp(current, 1, maxConsensusValue);
    }

    if (hasAppliedDemoDefaultsRef.current) {
      return clamp(current, 1, maxConsensusValue);
    }

    if (!hasTouchedConsensusThreshold) {
      return defaultConsensusValue;
    }

    return clamp(current, 1, maxConsensusValue);
  });
}, [activeAlgorithmIds, hasTouchedConsensusThreshold, isDemoProject]);

  useEffect(() => {
    if (!selectedGene) return;

    if (!networkNodes.some((node) => node.id === selectedGene)) {
      setSelectedGene(null);
    }
  }, [networkNodes, selectedGene]);

  const handleGraphReady = useCallback((cy: Core | null) => {
    networkGraphRef.current = cy;
  }, []);

  const handleOpenPerturbation = useCallback((gene: string) => {
    setPerturbationEntryGene(gene);
    setResultsHubView("perturbation");
  }, [setResultsHubView]);

  const handleSelectedAlgorithmIdsChange = useCallback((value: string[]) => {
    // Methods without results for this group are not listed; keep their choice.
    setSelectedAlgorithmIds((current) => [...value, ...current.filter((id) => !scopeAlgorithmIds.includes(id))]);
    setSelectedGene(null);
    setSelectedEdgeKey(null);
    setIsolatedGene(null);
  }, [scopeAlgorithmIds]);

  const handleSelectedResultScopeIdChange = useCallback((value: string) => {
    setChosenScope({ projectId, id: value });
    setSelectedGene(null);
    setSelectedEdgeKey(null);
    setIsolatedGene(null);
  }, [projectId]);

  const handleEvidenceThresholdChange = useCallback((value: number) => {
    touchResultSettings();
    setEvidenceThreshold(value);
  }, []);

  const handleConfidenceThresholdChange = useCallback((value: number) => {
    touchResultSettings();
    setConfidenceThreshold(value);
  }, []);

  const handleDirectionConfidenceThresholdChange = useCallback((value: number) => {
    touchResultSettings();
    setDirectionConfidenceThreshold(value);
  }, []);

  const handleSignConfidenceThresholdChange = useCallback((value: number) => {
    touchResultSettings();
    setSignConfidenceThreshold(value);
  }, []);

  const handleConsensusThresholdChange = useCallback((value: number) => {
    touchResultSettings();
    setHasTouchedConsensusThreshold(true);
    setConsensusThreshold(value);
  }, []);

  const handleOpenResultsGuide = useCallback(() => {
    setIsResultsGuideOpen(true);
  }, []);

  const resultControls = useCallback((withSearch: boolean, methodsOnly = false) => (
    <div className="flex w-full items-center gap-2 sm:w-auto sm:justify-end">
      {withSearch && <label className="relative block min-w-0 max-sm:flex-1 sm:w-[185px] lg:w-[205px]">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-slate-500" aria-hidden="true">
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none">
            <circle cx="8.5" cy="8.5" r="5.25" stroke="currentColor" strokeWidth="1.8" />
            <path d="m12.4 12.4 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </span>
        <input
          value={tableSearch}
          onChange={(event) => setTableSearch(event.target.value)}
          placeholder="Search genes"
          aria-label="Search genes"
          className="h-9 w-full min-w-0 rounded-full border border-slate-200 bg-white max-sm:h-11 max-sm:text-base max-sm:pr-2 pl-9 pr-7 text-dense font-semibold text-slate-700 outline-none transition placeholder:font-medium placeholder:text-slate-500 hover:border-brand/30 focus:border-brand/40 focus:ring-4 focus:ring-brand/10"
        />
        {tableSearch ? (
          <button
            type="button"
            onClick={() => setTableSearch("")}
            aria-label="Clear gene search"
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" aria-hidden="true">
              <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}
      </label>}
      <ResultsControlsSection
        compact
        methodsOnly={methodsOnly}
        projectId={projectId}
        completedAlgorithmIds={scopeAlgorithmIds}
        algorithmCatalog={algorithmCatalog}
        selectedAlgorithmIds={isGroupScope ? activeAlgorithmIds : selectedAlgorithmIds}
        onChangeSelectedAlgorithmIds={handleSelectedAlgorithmIdsChange}
        resultScopes={availableResultScopes}
        selectedResultScopeId={selectedResultScopeId}
        onChangeSelectedResultScopeId={handleSelectedResultScopeIdChange}
        evidenceThreshold={evidenceThreshold}
        onChangeEvidenceThreshold={handleEvidenceThresholdChange}
        confidenceThreshold={confidenceThreshold}
        onChangeConfidenceThreshold={handleConfidenceThresholdChange}
        confidenceRecoveryTopFraction={confidenceRecoveryTopFraction}
        onApplyConfidenceRecoveryTopFraction={applyConfidenceRecoveryTopFraction}
        isApplyingConfidenceRecoveryTopFraction={isApplyingConfidenceRecoveryRank}
        confidenceRecoveryUpdateError={confidenceRecoveryRankError}
        directionConfidenceThreshold={directionConfidenceThreshold}
        onChangeDirectionConfidenceThreshold={handleDirectionConfidenceThresholdChange}
        signConfidenceThreshold={signConfidenceThreshold}
        onChangeSignConfidenceThreshold={handleSignConfidenceThresholdChange}
        consensusThreshold={consensusThreshold}
        maxConsensusThreshold={Math.max(activeAlgorithmIds.length, 1)}
        onChangeConsensusThreshold={handleConsensusThresholdChange}
        isConsensusView={activeAlgorithmIds.length >= 2}
        isGuideOpen={isResultsGuideOpen}
        onOpenGuide={handleOpenResultsGuide}
      />
    </div>
  ), [
    tableSearch,
    projectId,
    scopeAlgorithmIds,
    isGroupScope,
    activeAlgorithmIds,
    algorithmCatalog,
    selectedAlgorithmIds,
    handleSelectedAlgorithmIdsChange,
    availableResultScopes,
    selectedResultScopeId,
    handleSelectedResultScopeIdChange,
    evidenceThreshold,
    handleEvidenceThresholdChange,
    confidenceThreshold,
    handleConfidenceThresholdChange,
    confidenceRecoveryTopFraction,
    applyConfidenceRecoveryTopFraction,
    isApplyingConfidenceRecoveryRank,
    confidenceRecoveryRankError,
    directionConfidenceThreshold,
    handleDirectionConfidenceThresholdChange,
    signConfidenceThreshold,
    handleSignConfidenceThresholdChange,
    consensusThreshold,
    handleConsensusThresholdChange,
    isResultsGuideOpen,
    handleOpenResultsGuide,
  ]);

  const graphControls = useMemo(() => resultControls(true), [resultControls]);

  const filterChipsElement = useMemo(() => (
    <>
      {evidenceThreshold > 0 && <button onClick={() => { touchResultSettings(); setEvidenceThreshold(0); }}>Evidence ≥ {Math.round(evidenceThreshold * 100)}% ×</button>}
      {confidenceThreshold > 0 && <button onClick={() => { touchResultSettings(); setConfidenceThreshold(0); }}>Confidence ≥ {Math.round(confidenceThreshold * 100)}% ×</button>}
      {directionConfidenceThreshold > 0 && <button onClick={() => { touchResultSettings(); setDirectionConfidenceThreshold(0); }}>Direction ≥ {Math.round(directionConfidenceThreshold * 100)}% ×</button>}
      {signConfidenceThreshold > 0 && <button onClick={() => { touchResultSettings(); setSignConfidenceThreshold(0); }}>Sign confidence ≥ {Math.round(signConfidenceThreshold * 100)}% ×</button>}
      {activeAlgorithmIds.length > 1 && consensusThreshold > 1 && <button onClick={() => { touchResultSettings(); setHasTouchedConsensusThreshold(true); setConsensusThreshold(1); }}>Support ≥ {consensusThreshold} ×</button>}
    </>
  ), [
    evidenceThreshold,
    confidenceThreshold,
    directionConfidenceThreshold,
    signConfidenceThreshold,
    activeAlgorithmIds.length,
    consensusThreshold,
  ]);

  const groupMethodName = useCallback((id: string) => algorithmMetaMap.get(id)?.name ?? id, [algorithmMetaMap]);
  // Computing a differential report can take longer than loading the graph.
  // Start it only when a reader opens Differential or requests an export.
  const [exportRequested, setExportRequested] = useState(false);
  const groupComparison = useGroupComparison(
    projectId,
    hasGroups && (resultsHubView === "groups" || exportRequested),
    JSON.stringify([latestJob?.job_id, completedTasks.map(task => [task.algorithm_id, task.completed_at_timestamp ?? task.completed_at]), project?.group_comparison?.status]),
  );
  const groupsRunning = allJobTasks.some(task => /^(running|queued)$/i.test(task.status));
  const showGeneInNetwork = useCallback((gene: string, side?: "a" | "b") => {
    resultTabsRef.current?.scrollIntoView({ behavior: "instant" });
    setTableSearch("");
    setIsolatedGene(gene);
    setSelectedEdgeKey(null);
    setSelectedGene(gene);
    setResultsHubView("network", undefined, side);
  }, [setResultsHubView]);
  const dataChoice: DataChoice = resultsHubView === "groups" ? "differential" : group ?? "a";
  const chooseData = (choice: DataChoice) => {
    setSelectedGene(null);
    setSelectedEdgeKey(null);
    setIsolatedGene(null);
    if (choice === "differential") return setResultsHubView("groups");
    // Stay on the same tab and panel, so the datasets can be compared in turn.
    if (resultsHubView !== "groups") setResultsHubView(resultsHubView, panel === panels[0] ? undefined : panel, choice);
    else setResultsHubView("network", undefined, choice);
  };
  const datasetItems = (names: { a: string; b: string }): DatasetMenuItem[] => {
    const dataset = (choice: "a" | "b") => {
      const scope = availableResultScopes.find(({ id }) => id === `group_${choice}`);
      const ready = scope && !scope.skipped;
      return {
        choice, label: names[choice], disabled: !ready, current: dataChoice === choice, onSelect: () => chooseData(choice),
        about: !ready ? (groupsRunning ? "No results yet" : "No results") : scope.cellCount ? `${scope.cellCount.toLocaleString()} cells` : undefined,
      };
    };
    return [dataset("a"), dataset("b"), {
      choice: "differential", label: "Differential", about: `${names.a} vs ${names.b}`,
      current: dataChoice === "differential", onSelect: () => chooseData("differential"),
    }];
  };

  const downloadOutputData = useMemo(() => ({
    insights: {
      projectId: projectId ?? undefined,
      algorithmEdgeRows: standardizedAlgorithmEdgeRows,
      algorithmMetaMap,
      algorithmResults,
      activeAlgorithmIds,
      selectedResultScopeId,
      tasks: allJobTasks,
      visualizationContext,
      isContextLoading: isVisualizationContextLoading,
    },
    methodRows: standardizedAlgorithmEdgeRows,
    consensusRows: consensusCandidateRows,
    filteredRows: activeEdges,
    literature,
    settings: {
      job_id: latestJob?.job_id,
      scope: selectedResultScopeId,
      ...(groupNames ? { cells: selectedScopeLabel } : {}),
      methods: activeAlgorithmIds,
      evidence_threshold: evidenceThreshold,
      confidence_threshold: confidenceThreshold,
      direction_confidence_threshold: directionConfidenceThreshold,
      sign_confidence_threshold: signConfidenceThreshold,
      minimum_method_support: consensusThreshold,
      literature_database: literature ? literatureCitation(literature) : null,
      comparison: { top_edges: 100, mode: "topology", metric: "jaccard" },
      trajectory_genes: visualizationContext?.trajectory?.genes ?? [],
      trajectory_lineage: visualizationContext?.trajectory?.lineages?.[0]?.name,
    },
    groupReport: groupComparison.report,
    groupName: groupNames ? selectedScopeLabel : null,
    loading: isLoadingCompletedResults || isVisualizationContextLoading || (hasGroups && !groupComparison.report && !groupComparison.failed),
    contextFailed: contextFailed || groupComparison.failed,
  }), [
    groupNames,
    selectedScopeLabel,
    groupComparison.report,
    groupComparison.failed,
    hasGroups,
    projectId,
    standardizedAlgorithmEdgeRows,
    algorithmMetaMap,
    algorithmResults,
    activeAlgorithmIds,
    selectedResultScopeId,
    allJobTasks,
    visualizationContext,
    isVisualizationContextLoading,
    consensusCandidateRows,
    activeEdges,
    literature,
    latestJob?.job_id,
    evidenceThreshold,
    confidenceThreshold,
    directionConfidenceThreshold,
    signConfidenceThreshold,
    consensusThreshold,
    isLoadingCompletedResults,
    contextFailed,
  ]);


  if (error) {
    return (
      <main className="min-h-screen bg-canvas text-slate-900">
        <section className="mx-auto max-w-[1180px] px-6 py-10 lg:px-10">
          <Link
            href="/projects"
            className="inline-flex rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-brand/30 hover:bg-brand-tint hover:text-brand"
          >
            Back to projects
          </Link>
          <div className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-6 shadow-sm">
            <p className="text-rose-700">{error}</p>
            <button
              type="button"
              onClick={reload}
              className="mt-4 inline-flex h-10 items-center rounded-full bg-brand px-5 text-sm font-bold text-white transition hover:bg-brand-strong"
            >
              Try again
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (isLoadingProject && !project) {
    return (
      <main className="min-h-screen bg-canvas text-slate-900">
        <section className="mx-auto flex max-w-[1180px] flex-col items-center justify-center px-6 py-32 lg:px-10">
          <span
            className="h-9 w-9 animate-spin rounded-full border-[3px] border-slate-200 border-t-brand"
            aria-hidden="true"
          />
          <p className="mt-4 text-sm font-semibold text-slate-500">Loading project…</p>
        </section>
      </main>
    );
  }

  const analysisSummary = (() => {
    const total = allJobTasks.length;
    const completedCount = allJobTasks.filter((t) => t.status === "Completed").length;
    const runningTasks = allJobTasks.filter((t) => t.status === "Running");
    const queuedTasks = allJobTasks.filter((t) => t.status === "Queued");
    const stoppingTasks = allJobTasks.filter((t) => t.status === "Stopping");
    const failedCount = allJobTasks.filter((t) => t.status === "Failed").length;
    const stoppedCount = allJobTasks.filter((t) => t.status === "Stopped").length;
    const warningCount = allJobTasks.filter(
      (t) => t.status === "Completed" && t.latest_attempt_status === "Failed",
    ).length;

    const conversionStatus = project?.h5ad_conversion_status;
    const isConverting =
      stoppingTasks.length === 0 &&
      (conversionStatus === "queued" || conversionStatus === "running");
    const isEstimatingPseudotime = pseudotimeEstimation?.status === "Running";
    const hasActiveWork =
      runningTasks.length > 0 ||
      queuedTasks.length > 0 ||
      stoppingTasks.length > 0 ||
      isConverting ||
      isEstimatingPseudotime;

    const finished = completedCount + failedCount + stoppedCount;
    const runningProgress = runningTasks.reduce((sum, task) => {
      const pct = Number(task.progress_percent ?? 0);
      return sum + (Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) / 100 : 0);
    }, 0);
    const overallProgress =
      total > 0 ? Math.round(((finished + runningProgress) / total) * 100) : 0;

    if (projectSetupError) {
      return {
        tone: "issue" as const,
        title: isMatrixSetupError ? "Matrix needs attention" : "Setup needs attention",
        subtitle: projectSetupError,
        triggerLabel: isMatrixSetupError ? "Matrix issue" : "Setup issue",
        triggerDetail: null as string | null,
        progressPercent: null as number | null,
      };
    }

    if (hasActiveWork) {
      const primaryName = runningTasks[0]
        ? (algorithmMetaMap.get(runningTasks[0].algorithm_id)?.name ?? runningTasks[0].algorithm_id)
        : null;
      const detail = isConverting
        ? conversionStatus === "running"
          ? "Converting AnnData…"
          : "AnnData queued"
        : isEstimatingPseudotime
          ? "Estimating pseudotime…"
          : primaryName
            ? `Running ${primaryName}${runningTasks.length > 1 ? ` + ${runningTasks.length - 1}` : ""}`
            : stoppingTasks.length > 0
              ? "Stopping…"
              : `${queuedTasks.length} waiting`;
      return {
        tone: "running" as const,
        title: "Analysis running",
        subtitle: `${completedCount} of ${total} methods complete · ${detail}`,
        triggerLabel: "Dataset & methods",
        triggerDetail: total > 0 ? `${completedCount}/${total} · ${detail}` : "Preparing",
        progressPercent: overallProgress,
      };
    }

    const hasIssues = failedCount > 0 || stoppedCount > 0 || warningCount > 0;
    const issueParts = [
      failedCount > 0 ? `${failedCount} failed` : null,
      stoppedCount > 0 ? `${stoppedCount} stopped` : null,
      warningCount > 0 ? `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}` : null,
    ].filter(Boolean);

    if (total === 0) {
      return {
        tone: "neutral" as const,
        title: "Analysis details",
        subtitle: "Dataset & method configuration",
        triggerLabel: "Dataset & methods",
        triggerDetail: null as string | null,
        progressPercent: null as number | null,
      };
    }

    if (hasIssues) {
      return {
        tone: "issue" as const,
        title: "Analysis details",
        subtitle: [`${completedCount} of ${total} complete`, ...issueParts].join(" · "),
        triggerLabel: "Dataset & methods",
        triggerDetail: `${completedCount}/${total} · ${issueParts.join(" · ")}`,
        progressPercent: null as number | null,
      };
    }

    return {
      tone: "complete" as const,
      title: "Completed analysis",
      subtitle: `${total} of ${total} methods complete`,
      triggerLabel: "Dataset & methods",
      triggerDetail: `${total}/${total}`,
      progressPercent: null as number | null,
    };
  })();

  const drawerReproFooter = (() => {
    const parts: string[] = [];
    if (coordinateSpecies && coordinateSpecies !== "other") {
      parts.push(
        String(coordinateSpecies)
          .replaceAll("_", " ")
          .replace(/^\w/, (char) => char.toUpperCase()),
      );
    }
    const ptSource = visualizationContext?.trajectory?.pseudotime_source;
    if (ptSource === "estimated") {
      parts.push("Slingshot pseudotime");
    } else if (ptSource === "uploaded") {
      parts.push("Uploaded pseudotime");
    } else if (metadata?.has_pseudotime === true) {
      parts.push("Pseudotime included");
    } else if (metadata?.has_pseudotime === false) {
      parts.push("No pseudotime");
    }
    if (project?.confidence_run_mode === "fixed" && project?.confidence_bootstrap_runs) {
      parts.push(`${project.confidence_bootstrap_runs} confidence runs`);
    } else if (project?.confidence_run_mode === "automatic") {
      parts.push("Automatic confidence");
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  })();

  const stopProjectHandler =
    isReadOnly || !hasStoppableTasks
      ? undefined
      : () => {
          setStopProjectError("");
          setIsStopProjectModalClosing(false);
          setIsStopProjectModalOpen(true);
        };

  return (
    <main className="min-h-screen bg-canvas text-slate-900">
      {backgroundActionError ? (
        <div
          role="alert"
          className="fixed bottom-6 left-6 right-6 z-[95] flex max-w-sm items-start gap-3 rounded-2xl border border-rose-200 bg-white px-4 py-3 text-sm font-semibold text-rose-700 shadow-xl shadow-slate-900/10 sm:left-auto"
        >
          <span className="min-w-0 flex-1">{backgroundActionError}</span>
          <button
            type="button"
            onClick={() => setBackgroundActionError("")}
            aria-label="Dismiss stop error"
            className="shrink-0 rounded-full px-1 text-lg leading-none text-rose-400 transition hover:bg-rose-50 hover:text-rose-700"
          >
            ×
          </button>
        </div>
      ) : null}
      <section className="relative overflow-x-clip overflow-y-visible bg-canvas">
        {/* Every results view uses the full page width, matching the network
          * view (figure and table side by side). */}
        <div className="relative mx-auto max-w-[2400px] px-5 pb-8 pt-5 sm:px-6 lg:px-10 lg:pt-6">
          {submitted && project && projectId && !isReadOnly && (
            <ProjectShareLink key={projectId} projectId={projectId} expiresAt={project.expires_at}
              submitted status={latestJob?.overall_status} uploading={project.upload_status === "waiting_for_upload"} />
          )}
          <ProjectHeader
            projectName={projectTitle}
            projectId={isDemoProject ? undefined : projectId}
            title={groupNames ? <DatasetMenu name={formatFileNameForDisplay(projectTitle, 44)} items={datasetItems(groupNames)} /> : undefined}
            share={isDemoProject ? <DemoAbout id={projectId} /> : isSharedProject ? <SharedProjectBadge />
              : project && projectId && !submitted ? <ProjectShareLink key={projectId} projectId={projectId} expiresAt={project.expires_at} status={latestJob?.overall_status} /> : null}
            progressPercent={analysisSummary.progressPercent}
            alertBanner={
              projectSetupError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs font-semibold text-amber-900"
                >
                  <span className="min-w-0 flex-1">
                    {isMatrixSetupError ? "Matrix needs attention: " : "Setup needs attention: "}
                    {projectSetupError}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsAnalysisDrawerOpen(true)}
                    className="shrink-0 font-bold text-amber-950 underline underline-offset-2"
                  >
                    View details
                  </button>
                </div>
              ) : null
            }
            actions={(
              <>
                <AnalysisSetupSection
                  title={analysisSummary.title}
                  subtitle={analysisSummary.subtitle}
                  tone={analysisSummary.tone}
                  triggerLabel={analysisSummary.triggerLabel}
                  triggerDetail={analysisSummary.triggerDetail}
                  progressPercent={analysisSummary.progressPercent}
                  onStopProject={stopProjectHandler}
                  open={isAnalysisDrawerOpen}
                  onOpenChange={setIsAnalysisDrawerOpen}
                  footer={drawerReproFooter}
                >
                  {isAnalysisDrawerOpen ? (
                    <>
                      {projectSetupError ? (
                        <DatasetValidationIssuesSection
                          issues={isMatrixSetupError ? matrixValidationIssues : []}
                          fallbackMessage={projectSetupError}
                          heading={
                            isMatrixSetupError ? "Validation issues" : "Setup issue"
                          }
                          description={
                            isMatrixSetupError
                              ? "Fix these before this project can start an analysis."
                              : "GRNScope could not finish preparing this project."
                          }
                          fallbackTitle={
                            isMatrixSetupError
                              ? "Matrix validation issue"
                              : "Project setup failed"
                          }
                          fallbackCode={setupErrorType ?? "project_setup"}
                        />
                      ) : null}

                      <DatasetPreprocessingSection
                        projectId={projectId}
                        inputGeneCount={metadata?.gene_count}
                        cellCount={metadata?.cell_count}
                        finalGeneCount={metadata?.preprocessing_result?.gene_count}
                        matrixTreatmentLabel={matrixTreatmentLabel}
                        preprocessing={metadata?.preprocessing}
                        preprocessingStatus={
                          metadata?.preprocessing_status ??
                          project?.preprocessing_status
                        }
                        preprocessingResult={metadata?.preprocessing_result}
                        methodAdjustments={methodGeneAdjustments}
                        divided={allJobTasks.length > 0}
                        compact
                      />

                      <AlgorithmCardsSection
                        tasks={allJobTasks}
                        algorithmMetaMap={algorithmMetaMap}
                        onOpenAlgorithmError={(task, anchorElement) => {
                          let displayMessage = GENERAL_ALGORITHM_FAILURE_MESSAGE;
                          let displayErrorType = task.errorType;

                          if (
                            isCellOracleSpeciesMismatch(
                              task.algorithmId,
                              task.errorMessage ?? "",
                            )
                          ) {
                            const selectedSpecies = String(project?.celloracle?.species ?? "human");
                            const selectedSpeciesLabel = selectedSpecies
                              .replaceAll("_", " ")
                              .replace(/\b\w/g, (character) => character.toUpperCase());
                            displayMessage = `CellOracle found no transcription factors shared by this dataset and the ${selectedSpeciesLabel} base regulatory network. Confirm that ${selectedSpeciesLabel} is the correct species and that the matrix uses ${selectedSpeciesLabel} gene identifiers.`;
                            displayErrorType = CELLORACLE_SPECIES_ERROR_TYPE;
                          }

                          setActiveAlgorithmError({
                            task: {
                              ...task,
                              errorMessage: displayMessage,
                              errorType: displayErrorType,
                            },
                            anchorElement,
                          });
                        }}
                        readOnly={isReadOnly}
                        onStopAlgorithm={(task) => requestAlgorithmAction("stop", task)}
                        onRerunAlgorithm={(task) => requestAlgorithmAction("rerun", task)}
                        compact
                      />
                    </>
                  ) : null}
                </AnalysisSetupSection>

                <FileDownloadMenuModal
                  key={projectId}
                  projectId={projectId}
                  apiBase={API_BASE}
                  onRequestContext={() => {
                    requestContext();
                    setExportRequested(true);
                    if (groupComparison.failed) groupComparison.retry();
                  }}
                  outputData={downloadOutputData}
                />
              </>
            )}
          />

          <div ref={resultTabsRef} className="scroll-mt-[var(--grnscope-header-height)]" aria-hidden="true" />
          <div hidden={resultsHubView === "groups"} className="grn-enter grn-enter-3 top-[var(--grnscope-header-height)] z-[45] -mx-5 mt-3 sm:sticky border-b border-ink/15 bg-canvas/92 px-5 pt-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
            <ResultsHubViewSelector
              view={resultsHubView}
              onChange={view => {
                // Deep in a long view, a new one opens from its top.
                const tabs = resultTabsRef.current;
                if (tabs && tabs.getBoundingClientRect().top < 0) tabs.scrollIntoView({ behavior: "instant" });
                if (view === "trajectory" || view === "benchmark") requestContext();
                setResultsHubView(view);
              }}
              onPrefetch={view => {
                if (view === "network") void loadNetwork().catch(() => {});
                else if (view === "perturbation") void loadPerturbation().catch(() => {});
                else if (view === "groups") void loadGroups().catch(() => {});
                else {
                  void loadResultsInsights().catch(() => {});
                  if (view === "trajectory" || view === "benchmark") requestContext();
                }
              }}
              cellOracleReady={cellOracleReady}
              cellOracleStatus={cellOracleTask?.status}
              hasTrajectory={hasTrajectory}
              hasGroundTruth={hasGroundTruth}
              unavailableNote={isDemoProject && hasGroups ? "Not part of this demo. Open the Sex determination demo to see it." : undefined}
            />
          </div>

          <ResultsHubSection view={resultsHubView}>
            {contextFailed && (resultsHubView === "trajectory" || resultsHubView === "benchmark") &&
              <p role="alert">Could not load view data. <button className="underline" onClick={requestContext}>Try again</button></p>}

            {mountedViews.perturbation && projectId ? (
              <div hidden={resultsHubView !== "perturbation"}>
                <PerturbationAnalysisSection
                  key={group ?? "all"}
                  group={group}
                  projectId={projectId}
                  cellOracleStatus={cellOracleTask?.status}
                  readOnly={isReadOnly}
                  initialGene={perturbationEntryGene}
                />
              </div>
            ) : null}

            {resultsHubView === "groups" ? (
              <GroupComparisonSection
                report={groupComparison.report}
                failed={groupComparison.failed}
                onRetry={groupComparison.retry}
                running={groupsRunning}
                methodName={groupMethodName}
                onShowNetwork={showGeneInNetwork}
              />
            ) : null}

            <div hidden={resultsHubView === "perturbation" || resultsHubView === "groups"}>
              {isPreparingFinishedResults && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-slate-200 border-t-brand"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-950">
                        Preparing finished results
                      </p>
                      <p className="mt-1 text-sm leading-6 text-slate-600">
                        Loading saved edge files and building the visualizations. No action is needed.
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {loadedCompletedAlgorithmCount}/{completedAlgorithmIds.length} loaded
                    </span>
                  </div>
                </div>
              )}

              {completedResultsError &&
              loadedCompletedAlgorithmCount > 0 &&
              !isPreparingFinishedResults ? (
                <div
                  className="rounded-2xl border border-amber-200 bg-amber-50 p-5"
                  role="alert"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-amber-900">
                        Some saved results could not be loaded
                      </p>
                      <p className="mt-1 text-sm leading-6 text-amber-800">
                        {completedResultsError}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={reload}
                      className="inline-flex h-9 items-center rounded-full border border-amber-300 bg-white px-4 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                    >
                      Try again
                    </button>
                  </div>
                </div>
              ) : null}

              {isPreparingFinishedResults ? null : resultsAvailabilityNotice ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 p-8 text-center">
                  <p className="text-lg font-bold text-slate-950">{resultsAvailabilityNotice.title}</p>
                  <p className="mt-3 text-sm leading-6 text-slate-600">
                    {resultsAvailabilityNotice.description}
                  </p>
                  {resultsAvailabilityNotice.canRetry ? (
                    <button
                      type="button"
                      onClick={reload}
                      className="mt-5 inline-flex h-10 items-center rounded-full bg-brand px-5 text-sm font-bold text-white transition hover:bg-brand-strong"
                    >
                      Try again
                    </button>
                  ) : null}
                </div>
              ) : (
                <>
                  {(panels.length > 1 || isAnalysis) && (
                    <div className="relative mb-4 flex flex-wrap items-center justify-between gap-2">
                      {panels.length > 1 && <AnalysisNavigation panels={panels} current={panel} open={name => setResultsHubView(resultsHubView, name === panels[0] ? undefined : name)} />}
                      {isAnalysis && <div className="ml-auto">{resultControls(false, true)}</div>}
                    </div>
                  )}
                  {isAnalysis && projectId && (
                    <RegulatoryInsights
                      key={projectId + ":" + selectedResultScopeId + ":" + panel}
                      projectId={projectId}
                      scope={selectedResultScopeId}
                      scopeLabel={selectedScopeLabel}
                      allEdges={activeAlgorithmIds.length > 1 ? consensusCandidateRows : standardizedAlgorithmEdgeRows[activeAlgorithmIds[0]] ?? []}
                      initialGene={selectedGene ?? ""}
                      openGene={showGeneInNetwork}
                    />
                  )}
                  {mountedViews.insights ? (
                    <div hidden={isAnalysis || resultsHubView === "network" || resultsHubView === "perturbation"}>
                      <ResultsInsightsSection
                        projectId={projectId ?? undefined}
                        view={
                          resultsHubView === "agreement" ||
                          resultsHubView === "trajectory" ||
                          resultsHubView === "benchmark"
                            ? resultsHubView
                            : mountedViews.lastInsightsView
                        }
                        algorithmEdgeRows={standardizedAlgorithmEdgeRows}
                        algorithmMetaMap={algorithmMetaMap}
                        algorithmResults={algorithmResults}
                        activeAlgorithmIds={activeAlgorithmIds}
                        selectedResultScopeId={selectedResultScopeId}
                        tasks={allJobTasks}
                        visualizationContext={visualizationContext}
                        isContextLoading={isVisualizationContextLoading}
                        onTrajectoryGenesChange={setTrajectoryRequestedGenes}
                      />
                    </div>
                  ) : null}

                  {mountedViews.network ? (
                    <div className="min-w-0" hidden={isAnalysis || resultsHubView !== "network"}>
                      <NetworkVisualizationSection
                        projectName={project?.project_name?.trim() || (isDemoProject ? "Demo Project" : "Untitled project")}
                        projectId={projectId ?? ""}
                        scope={selectedResultScopeId}
                        selectedAlgorithmIds={activeAlgorithmIds}
                        scopeLabel={selectedScopeLabel}
                        filterSummary={`Evidence ≥ ${Math.round(evidenceThreshold * 100)}%; confidence ≥ ${Math.round(confidenceThreshold * 100)}%; direction confidence ≥ ${Math.round(directionConfidenceThreshold * 100)}%; sign confidence ≥ ${Math.round(signConfidenceThreshold * 100)}%; support ≥ ${consensusThreshold}`}
                        filterChips={filterChipsElement}
                        networkLayout={networkLayout}
                        setNetworkLayout={setNetworkLayout}
                        onExportNetwork={handleExportNetwork}
                        onExportCircosPng={handleExportCircosPng}
                        onGraphReady={handleGraphReady}
                        genomeReference={genomeReference}
                        literature={literature}
                        literatureNotice={literatureNotice}
                        networkNodes={networkNodes}
                        filteredNetworkEdges={filteredNetworkEdges}
                        selectedGene={selectedGene}
                        selectedEdgeKey={selectedEdgeKey}
                        setSelectedGene={setSelectedGene}
                        setSelectedEdgeKey={setSelectedEdgeKey}
                        selectedNode={selectedNode}
                        isolatedGene={isolatedGene}
                        setIsolatedGene={setIsolatedGene}
                        cellOracleReady={cellOracleReady}
                        perturbationGenes={perturbationGenes}
                        onOpenPerturbation={handleOpenPerturbation}
                        resultsControls={graphControls}
                      />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </ResultsHubSection>

          <ResultsGuideModal
            open={isResultsGuideOpen}
            onClose={() => setIsResultsGuideOpen(false)}
          />
          <AlgorithmErrorPopover
            task={activeAlgorithmError?.task ?? null}
            anchorElement={activeAlgorithmError?.anchorElement ?? null}
            onClose={() => setActiveAlgorithmError(null)}
          />

          {pendingAlgorithmAction && (
            <div
              className={`fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/45 px-6 py-10 ${
                isAlgorithmActionModalClosing ? "animate-modal-overlay-out" : "animate-modal-overlay"
              }`}
              onClick={closeAlgorithmActionModal}
            >
              <div
                ref={modalDialog}
                role="dialog"
                aria-modal="true"
                aria-label={pendingAlgorithmAction.type === "stop" ? "Stop algorithm" : "Run algorithm again"}
                className={`w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl shadow-slate-900/20 ${
                  isAlgorithmActionModalClosing ? "animate-modal-panel-out" : "animate-modal-panel"
                }`}
                onClick={(event) => event.stopPropagation()}
              >
                <p className="text-xs font-bold uppercase tracking-widest text-brand">
                  {pendingAlgorithmAction.type === "stop" ? "Stop algorithm" : "Run again"}
                </p>
                <h3 className="mt-3 text-2xl font-bold tracking-tight text-slate-950">
                  {pendingAlgorithmAction.type === "stop"
                    ? `Stop ${pendingAlgorithmAction.algorithmName}?`
                    : `Run ${pendingAlgorithmAction.algorithmName} again?`}
                </h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  {pendingAlgorithmAction.type === "stop"
                    ? "This will terminate the current run. Partial results will not be used."
                    : "This will start a fresh run using the same project input files."}
                </p>

                {algorithmActionError ? (
                  <p
                    className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700"
                    role="alert"
                  >
                    {algorithmActionError}
                  </p>
                ) : null}

                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeAlgorithmActionModal}
                    disabled={isAlgorithmActionSubmitting || isAlgorithmActionModalClosing}
                    className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmAlgorithmAction}
                    disabled={isAlgorithmActionSubmitting || isAlgorithmActionModalClosing}
                    className={`rounded-full px-4 py-2 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      pendingAlgorithmAction.type === "stop"
                        ? "bg-rose-600 hover:bg-rose-700"
                        : "bg-brand hover:bg-brand-strong"
                    }`}
                  >
                    {isAlgorithmActionSubmitting
                      ? "Working..."
                      : pendingAlgorithmAction.type === "stop"
                        ? "Stop"
                        : "Run again"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {isStopProjectModalOpen ? (
            <StopProjectModal
              projectName={
                project?.project_name?.trim() || (isDemoProject ? "Demo Project" : "Untitled project")
              }
              runningCount={stopRunningCount}
              queuedCount={stopQueuedCount}
              isStopping={isStoppingProject}
              isClosing={isStopProjectModalClosing}
              error={stopProjectError}
              onCancel={closeStopProjectModal}
              onConfirm={confirmStopProject}
            />
          ) : null}
        </div>
      </section>
    </main>
  );
}
