"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { CreateProjectPrefill } from "./_components/CreateProjectFlow";

const CreateProjectFlow = dynamic(
  () => import("./_components/CreateProjectFlow"),
  { ssr: false },
);

import type { GeneSelectionStage } from "./_components/CreateProjectModal";
import ProjectCard, { getProjectStatusLabel } from "./_components/ProjectCard";
import ProjectsToolbar, {
  type ProjectSortKey,
  type ProjectStatusOption,
} from "./_components/ProjectsToolbar";
import { Project, ProjectJob } from "./_types/project";
import { projectCreatedTimeValue } from "./_lib/time";
import DeleteProjectModal from "./_components/DeleteProjectModal";
import StopProjectModal from "./_components/StopProjectModal";
import RenameProjectModal from "./_components/RenameProjectModal";
import { API_BASE } from "../_lib/apiConfig";
import { startPolling } from "../_lib/polling";
import { apiFetch } from "../_lib/clientIdentity";
import { MODAL_EXIT_MS } from "../_lib/motion";
import {
  loadProjectHistory as fetchProjectHistory,
  readCachedProjectHistory,
  writeCachedProjectHistory,
} from "./_lib/projectHistoryCache";

export type AlgorithmParameter = {
  name: string;
  label?: string;
  description?: string;
  default?: unknown;
  required?: boolean;
  value_type?: string;
  options?: unknown[];
  minimum?: number;
  maximum?: number;
  exclusive_minimum?: number;
  exclusive_maximum?: number;
  step?: number;
  advanced?: boolean;
};

export type ProjectAlgorithm = {
  id: string;
  name: string;
  tagline: string;
  category: string;
  requiresPseudotime: boolean;
  directed: boolean;
  signed: boolean;
  publication: string;
  year: string;
  journal: string;
  dockerVersion: string;
  paperUrl: string;
  sourceUrl: string | null;
  strengths: string[];
  limitations: string[];
  recommendedUseCases: string[];
  detail: string;
  recommended: boolean;
  runner: string;
  parameters: AlgorithmParameter[];
};

function readPrefillBoolean(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return fallback;
}

function ProjectsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createPrefill, setCreatePrefill] = useState<CreateProjectPrefill>();
  const [projectHistory, setProjectHistory] = useState<Project[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyReload, setHistoryReload] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [projectPendingDelete, setProjectPendingDelete] = useState<Project | null>(null);
  const [isDeleteModalClosing, setIsDeleteModalClosing] = useState(false);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [projectPendingRename, setProjectPendingRename] = useState<Project | null>(null);
  const [isRenameModalClosing, setIsRenameModalClosing] = useState(false);
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [projectPendingStop, setProjectPendingStop] = useState<Project | null>(null);
  const [isStopModalClosing, setIsStopModalClosing] = useState(false);
  const [isStoppingProject, setIsStoppingProject] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortKey, setSortKey] = useState<ProjectSortKey>("newest");

  const visibleProjectHistory = useMemo(
    () => projectHistory.filter((project) => project.id !== "demo"),
    [projectHistory],
  );

  // Status filter chips, in a stable display order, showing only statuses that
  // are actually present in the library along with their counts.
  const statusOptions = useMemo<ProjectStatusOption[]>(() => {
    const counts = new Map<string, number>();
    for (const project of visibleProjectHistory) {
      const label = getProjectStatusLabel(project);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const order = [
      "Running",
      "Queued",
      "Stopping",
      "Partially completed",
      "Completed",
      "Stopped",
      "Failed",
      "Setup issue",
      "No run",
    ];
    const ordered = order
      .filter((label) => counts.has(label))
      .map((label) => ({ label, count: counts.get(label) as number }));
    // Include any status not covered by the known order, just in case.
    const extras = [...counts.keys()]
      .filter((label) => !order.includes(label))
      .map((label) => ({ label, count: counts.get(label) as number }));
    return [...ordered, ...extras];
  }, [visibleProjectHistory]);

  // Reset the status chip if it no longer matches any project (e.g. the last
  // "Failed" project was deleted).
  useEffect(() => {
    if (statusFilter === "all") return;
    if (!statusOptions.some((option) => option.label === statusFilter)) {
      setStatusFilter("all");
    }
  }, [statusFilter, statusOptions]);

  const displayedProjects = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = visibleProjectHistory.filter((project) => {
      const matchesSearch =
        !query ||
        project.name.toLowerCase().includes(query) ||
        (project.description ?? "").toLowerCase().includes(query);
      const matchesStatus =
        statusFilter === "all" || getProjectStatusLabel(project) === statusFilter;
      return matchesSearch && matchesStatus;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortKey === "name") {
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      }
      const timeA = projectCreatedTimeValue(a.createdAtTimestamp, a.createdAt);
      const timeB = projectCreatedTimeValue(b.createdAtTimestamp, b.createdAt);
      return sortKey === "oldest" ? timeA - timeB : timeB - timeA;
    });
    return sorted;
  }, [visibleProjectHistory, searchQuery, statusFilter, sortKey]);

  useEffect(() => {
    if (searchParams.get("create") !== "1") return;
    let isCancelled = false;
    const sourceProjectId = searchParams.get("source");
    const preselectedAlgorithm = searchParams.get("algorithm")?.trim().toUpperCase();

    const openCreateFlow = async () => {
      let nextPrefill: CreateProjectPrefill | undefined;
      if (sourceProjectId) {
        try {
          const response = await apiFetch(`${API_BASE}/projects/${sourceProjectId}`);
          if (response.ok) {
            const data = await response.json();
            const source = data.project ?? {};
            const preprocessing = source.preprocessing ?? {};
            const enabledGeneSelectionStages = Array.isArray(
              preprocessing.enabled_stages,
            )
              ? preprocessing.enabled_stages.filter(
                  (stage: unknown): stage is GeneSelectionStage =>
                    stage === "detection" ||
                    stage === "trajectory" ||
                    stage === "variance",
                )
              : ["detection"];
            const sourceName = String(source.project_name ?? "Untitled project").trim();
            nextPrefill = {
              projectName: sourceName.toLowerCase().endsWith("(corrected)")
                ? sourceName
                : `${sourceName} (corrected)`,
              projectDescription: String(source.project_description ?? ""),
              matrixState: String(preprocessing.matrix_state ?? ""),
              datasetSpecies: String(preprocessing.dataset_species ?? ""),
              enabledGeneSelectionStages,
              detectionThreshold: String(
                preprocessing.detection?.minimum_cell_percent ?? "10",
              ),
              hvgGeneCount: String(preprocessing.variance?.gene_count ?? "500"),
              includeAllTFs: readPrefillBoolean(
                preprocessing.variance?.include_known_tfs,
                true,
              ),
              geneOrderingSource:
                preprocessing.trajectory?.gene_ordering_source === "upload"
                  ? "upload"
                  : "calculate",
              trajectoryPValue: String(
                preprocessing.trajectory?.p_value_threshold ?? "0.01",
              ),
              trajectoryBonferroni: readPrefillBoolean(
                preprocessing.trajectory?.bonferroni_correction,
                true,
              ),
              includeSignificantTFs: readPrefillBoolean(
                preprocessing.trajectory?.retain_significant_tfs,
                true,
              ),
              maxEdgesPerTarget: String(source.ranked_edges_per_target_limit ?? "20"),
              confidenceRunMode:
                source.confidence_run_mode === "fixed" ? "fixed" : "automatic",
              confidenceBootstrapRuns: String(
                source.confidence_bootstrap_runs ?? "15",
              ),
              selectedIds: Array.isArray(source.selected_algorithms)
                ? source.selected_algorithms.map(String)
                : [],
              algorithmParameters: source.algorithm_parameters ?? {},
              ensembleEnabled: readPrefillBoolean(source.ensemble_enabled, true),
              cellOracleSpecies: String(source.celloracle?.species ?? "human"),
            };
          }
        } catch {
          nextPrefill = undefined;
        }
      } else if (preselectedAlgorithm) {
        nextPrefill = { selectedIds: [preselectedAlgorithm] };
      }

      if (isCancelled) return;
      setCreatePrefill(nextPrefill);
      setIsCreateOpen(true);
      router.replace("/projects", { scroll: false });
    };

    void openCreateFlow();
    return () => {
      isCancelled = true;
    };
  }, [searchParams, router]);

  const openBlankCreateFlow = () => {
    setCreatePrefill(undefined);
    setIsCreateOpen(true);
  };

  useEffect(() => {
    let isCancelled = false;
    const cachedProjects = readCachedProjectHistory();
    if (cachedProjects) {
      setProjectHistory(cachedProjects);
      setIsLoading(false);
    }

    const loadProjectHistory = async () => {
      setHistoryError("");
      try {
        const projects = await fetchProjectHistory();
        if (!isCancelled) setProjectHistory(projects);
      } catch {
        if (!isCancelled) setHistoryError("We couldn’t refresh your projects. Check your connection and try again.");
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };
    loadProjectHistory();
    return () => {
      isCancelled = true;
    };
  }, [historyReload]);

  const activeProjectIdsKey = useMemo(
    () => JSON.stringify(
      visibleProjectHistory
        .filter((project) => {
          const latestJob = project.latestJob;
          if (!latestJob) return false;
          const overallStatus = latestJob.overall_status;
          const hasActiveTasks = latestJob.tasks?.some(
            (task) => task.status === "Queued" || task.status === "Running" || task.status === "Stopping",
          );
          return (
            overallStatus === "Queued" ||
            overallStatus === "Running" ||
            overallStatus === "Stopping" ||
            Boolean(hasActiveTasks)
          );
        })
        .map((project) => project.id).sort()),
    [visibleProjectHistory],
  );

  useEffect(() => {
    const activeProjectIds = JSON.parse(activeProjectIdsKey) as string[];
    if (activeProjectIds.length === 0) return;
    let isCancelled = false;
    const updateProjectStatuses = async (signal: AbortSignal) => {
      try {
        const responses = await Promise.all(
          activeProjectIds.map(async (projectId) => {
            try {
              const response = await apiFetch(`${API_BASE}/projects/${projectId}/status`, { signal });
              if (!response.ok) return null;
              const data = await response.json();
              return {
                projectId,
                geneCount: readOptionalDimension(data.project ?? {}, "gene"),
                cellCount: readOptionalDimension(data.project ?? {}, "cell"),
                latestJob: (data.latest_job ?? null) as ProjectJob | null,
              };
            } catch {
              return null;
            }
          }),
        );
        if (isCancelled) return;
        const latestJobMap = new Map(
          responses
            .filter(
              (item): item is {
                projectId: string;
                geneCount: number | null;
                cellCount: number | null;
                latestJob: ProjectJob | null;
              } => item !== null,
            )
            .map((item) => [item.projectId, item]),
        );
        setProjectHistory((currentProjects) =>
          currentProjects.map((project) => {
            if (!latestJobMap.has(project.id)) return project;
            const projectUpdate = latestJobMap.get(project.id);
            return {
              ...project,
              geneCount: projectUpdate?.geneCount ?? project.geneCount,
              cellCount: projectUpdate?.cellCount ?? project.cellCount,
              latestJob: projectUpdate?.latestJob ?? null,
            };
          }),
        );
      } catch {
        return;
      }
    };
    const stopPolling = startPolling(updateProjectStatuses, 5000, true);
    return () => {
      isCancelled = true;
      stopPolling();
    };
  }, [activeProjectIdsKey]);

  const handleProjectCreated = (project: Project) => {
    setProjectHistory((currentProjects) => {
      const nextProjects = [project, ...currentProjects];
      writeCachedProjectHistory(nextProjects);
      return nextProjects;
    });
    router.push(`/projects/${project.id}`);
  };

  // --- Delete flow ---
  const handleAskDeleteProject = (project: Project) => {
    setDeleteError(null);
    setIsDeleteModalClosing(false);
    setProjectPendingDelete(project);
  };

  const handleCancelDeleteProject = () => {
    if (isDeletingProject || !projectPendingDelete) return;
    setIsDeleteModalClosing(true);
    window.setTimeout(() => {
      setProjectPendingDelete(null);
      setIsDeleteModalClosing(false);
    }, MODAL_EXIT_MS);
  };

  const handleConfirmDeleteProject = async () => {
    if (!projectPendingDelete) return;
    try {
      setIsDeletingProject(true);
      setDeleteError(null);
      const response = await apiFetch(
        `${API_BASE}/projects/${projectPendingDelete.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setDeleteError("Failed to delete the project.");
        return;
      }
      const targetProjectId = projectPendingDelete.id;
      setDeletingProjectId(targetProjectId);
      setIsDeleteModalClosing(true);
      window.setTimeout(() => {
        setProjectPendingDelete(null);
        setIsDeleteModalClosing(false);
      }, MODAL_EXIT_MS);
      window.setTimeout(() => {
        setProjectHistory((currentProjects) => {
          const nextProjects = currentProjects.filter(
            (item) => item.id !== targetProjectId,
          );
          writeCachedProjectHistory(nextProjects);
          return nextProjects;
        });
        setDeletingProjectId(null);
      }, 300);
    } catch {
      setDeleteError("Could not connect to the server.");
    } finally {
      setIsDeletingProject(false);
    }
  };

  // --- Rename flow ---
  const handleAskRenameProject = (project: Project) => {
    setRenameError(null);
    setIsRenameModalClosing(false);
    setProjectPendingRename(project);
  };

  const handleCancelRenameProject = () => {
    if (isRenamingProject || !projectPendingRename) return;
    setIsRenameModalClosing(true);
    window.setTimeout(() => {
      setProjectPendingRename(null);
      setIsRenameModalClosing(false);
    }, MODAL_EXIT_MS);
  };

  const handleConfirmRenameProject = async (newName: string) => {
    if (!projectPendingRename) return;
    const targetProjectId = projectPendingRename.id;
    try {
      setIsRenamingProject(true);
      setRenameError(null);
      const response = await apiFetch(
        `${API_BASE}/projects/${targetProjectId}/name`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ project_name: newName }),
        },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        setRenameError(payload.detail || "Failed to rename the project.");
        return;
      }
      setProjectHistory((currentProjects) => {
        const nextProjects = currentProjects.map((item) =>
          item.id === targetProjectId ? { ...item, name: newName } : item,
        );
        writeCachedProjectHistory(nextProjects);
        return nextProjects;
      });
      setIsRenameModalClosing(true);
      window.setTimeout(() => {
        setProjectPendingRename(null);
        setIsRenameModalClosing(false);
      }, MODAL_EXIT_MS);
    } catch {
      setRenameError("Could not connect to the server.");
    } finally {
      setIsRenamingProject(false);
    }
  };

  // --- Stop flow ---
  const handleAskStopProject = (project: Project) => {
    setStopError(null);
    setIsStopModalClosing(false);
    setProjectPendingStop(project);
  };

  const handleCancelStopProject = () => {
    if (isStoppingProject || !projectPendingStop) return;
    setIsStopModalClosing(true);
    window.setTimeout(() => {
      setProjectPendingStop(null);
      setIsStopModalClosing(false);
    }, MODAL_EXIT_MS);
  };

  const handleConfirmStopProject = async () => {
    if (!projectPendingStop) return;
    const targetProjectId = projectPendingStop.id;
    try {
      setIsStoppingProject(true);
      setStopError(null);
      const response = await apiFetch(
        `${API_BASE}/projects/${targetProjectId}/stop`,
        { method: "POST" },
      );
      if (!response.ok) {
        setStopError("Failed to stop the project.");
        return;
      }
      setIsStopModalClosing(true);
      window.setTimeout(() => {
        setProjectPendingStop(null);
        setIsStopModalClosing(false);
      }, MODAL_EXIT_MS);
    } catch {
      setStopError("Could not connect to the server.");
    } finally {
      setIsStoppingProject(false);
    }
  };

  const stopTargetTasks = projectPendingStop?.latestJob?.tasks ?? [];
  const stopRunningCount = stopTargetTasks.filter(
    (task) => task.status === "Running" || task.status === "Stopping",
  ).length;
  const stopQueuedCount = stopTargetTasks.filter(
    (task) => task.status === "Queued",
  ).length;

  const showEmptyLibrary = !isLoading && visibleProjectHistory.length === 0;

  return (
    <main className="min-h-screen bg-[#f7fbff] text-slate-900">
      <section className="mx-auto max-w-[1180px] px-6 pb-16 pt-8 lg:px-10 lg:pb-20 lg:pt-10">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              Your projects
            </h1>
          </div>
          <button
            type="button"
            onClick={openBlankCreateFlow}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-[#1b75a6] px-5 text-sm font-bold text-white transition hover:bg-[#155f87]"
          >
            + New project
          </button>
        </div>

        {historyError && (
          <div role="alert" className="my-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <span>{historyError}</span>
            <button type="button" className="font-bold underline underline-offset-2" onClick={() => setHistoryReload((value) => value + 1)}>Try again</button>
          </div>
        )}

        {isLoading ? (
          <ProjectsLoadingSkeleton />
        ) : historyError && projectHistory.length === 0 ? null : showEmptyLibrary ? (
          <EmptyProjectsLibrary onCreate={openBlankCreateFlow} />
        ) : (
          <>
            <ProjectsToolbar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              statusOptions={statusOptions}
              activeStatus={statusFilter}
              onStatusChange={setStatusFilter}
              totalCount={visibleProjectHistory.length}
              sortKey={sortKey}
              onSortChange={setSortKey}
            />

            {displayedProjects.length === 0 ? (
              <NoMatchingProjects
                onClear={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
              />
            ) : (
              <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(17.25rem,100%),1fr))] gap-4">
                {displayedProjects.map((project) => (
                  <div
                    key={project.id}
                    className="origin-top overflow-visible"
                    style={{
                      opacity: deletingProjectId === project.id ? 0 : 1,
                      transform:
                        deletingProjectId === project.id
                          ? "translateY(12px) scale(0.95)"
                          : "translateY(0px) scale(1)",
                      transition: "opacity 280ms ease-out, transform 280ms ease-out",
                      pointerEvents: deletingProjectId === project.id ? "none" : "auto",
                    }}
                  >
                    <ProjectCard
                      project={project}
                      onRename={handleAskRenameProject}
                      onDelete={handleAskDeleteProject}
                      onStop={handleAskStopProject}
                      variant="library"
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {isCreateOpen ? (
          <CreateProjectFlow
            open={isCreateOpen}
            onClose={() => setIsCreateOpen(false)}
            onProjectCreated={handleProjectCreated}
            initialValues={createPrefill}
          />
        ) : null}

        <DeleteProjectModal
          project={projectPendingDelete}
          isDeleting={isDeletingProject}
          isClosing={isDeleteModalClosing}
          error={deleteError}
          onCancel={handleCancelDeleteProject}
          onConfirm={handleConfirmDeleteProject}
        />

        <StopProjectModal
          projectName={projectPendingStop?.name ?? null}
          runningCount={stopRunningCount}
          queuedCount={stopQueuedCount}
          isStopping={isStoppingProject}
          isClosing={isStopModalClosing}
          error={stopError}
          onCancel={handleCancelStopProject}
          onConfirm={handleConfirmStopProject}
        />

        <RenameProjectModal
          project={projectPendingRename}
          isSaving={isRenamingProject}
          isClosing={isRenameModalClosing}
          error={renameError}
          onCancel={handleCancelRenameProject}
          onConfirm={handleConfirmRenameProject}
        />
      </section>
    </main>
  );
}

export default function ProjectsPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#f7fbff]" />}>
      <ProjectsPageContent />
    </Suspense>
  );
}

function NoMatchingProjects({ onClear }: { onClear: () => void }) {
  return (
    <div className="mt-6 rounded-[1.5rem] border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <h2 className="text-lg font-bold text-slate-950">No matching projects</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
        No projects match your current search and filters.
      </p>
      <button
        type="button"
        onClick={onClear}
        className="mt-5 inline-flex h-10 items-center justify-center rounded-full border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition hover:border-[#1b75a6]/30 hover:bg-[#f2f9fc] hover:text-[#1b75a6]"
      >
        Clear filters
      </button>
    </div>
  );
}

function EmptyProjectsLibrary({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="mt-8 rounded-[1.5rem] border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <h2 className="text-lg font-bold text-slate-950">No projects yet</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
        Create your first project to upload an expression matrix and run GRN inference algorithms.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-10 items-center rounded-full bg-[#1b75a6] px-5 text-sm font-bold text-white transition hover:bg-[#155f87]"
        >
          Create a project
        </button>
        <Link
          href="/projects/demo"
          className="inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition hover:border-[#1b75a6]/30 hover:text-[#1b75a6]"
        >
          Open the demo
        </Link>
      </div>
    </div>
  );
}

function ProjectsLoadingSkeleton() {
  return (
    <div className="mt-8 grid grid-cols-[repeat(auto-fit,minmax(min(17.25rem,100%),1fr))] gap-4">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="h-[9.75rem] animate-pulse rounded-[1.1rem] border border-slate-200 bg-white p-4"
        >
          <div className="h-4 w-32 rounded-full bg-slate-100" />
          <div className="mt-3 h-3 w-24 rounded-full bg-slate-100" />
          <div className="mt-8 h-3 w-full rounded-full bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function toOptionalNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function readOptionalDimension(source: Record<string, unknown>, type: "gene" | "cell") {
  const camelKey = type === "gene" ? "geneCount" : "cellCount";
  const snakeKey = type === "gene" ? "gene_count" : "cell_count";
  return toOptionalNumber(source[camelKey] ?? source[snakeKey]);
}
