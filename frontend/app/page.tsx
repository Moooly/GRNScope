"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { API_BASE } from "./_lib/apiConfig";
import { startPolling } from "./_lib/polling";
import { apiFetch } from "./_lib/clientIdentity";
import { MODAL_EXIT_MS } from "./_lib/motion";
import DemoNetworkPreview from "./_components/DemoNetworkPreview";
import ProjectCard from "./projects/_components/ProjectCard";
import DeleteProjectModal from "./projects/_components/DeleteProjectModal";
import RenameProjectModal from "./projects/_components/RenameProjectModal";
import StopProjectModal from "./projects/_components/StopProjectModal";
import {
  loadProjectHistory as fetchProjectHistory,
  readCachedProjectHistory,
  writeCachedProjectHistory,
} from "./projects/_lib/projectHistoryCache";
import { Project, ProjectJob } from "./projects/_types/project";

const CreateProjectFlow = dynamic(() => import("./projects/_components/CreateProjectFlow"), {
  ssr: false,
  loading: () => null,
});

export default function HomePage() {
  const [projectHistory, setProjectHistory] = useState<Project[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyReload, setHistoryReload] = useState(0);
  const [isProjectHistoryLoading, setIsProjectHistoryLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [canScrollProjectHistoryRight, setCanScrollProjectHistoryRight] = useState(false);
  const projectHistoryRowRef = useRef<HTMLDivElement | null>(null);
  const router = useRouter();

  const [projectPendingDelete, setProjectPendingDelete] = useState<Project | null>(null);
  const [isDeleteModalClosing, setIsDeleteModalClosing] = useState(false);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [projectPendingRename, setProjectPendingRename] = useState<Project | null>(null);
  const [isRenameModalClosing, setIsRenameModalClosing] = useState(false);
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [projectPendingStop, setProjectPendingStop] = useState<Project | null>(null);
  const [isStopModalClosing, setIsStopModalClosing] = useState(false);
  const [isStoppingProject, setIsStoppingProject] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);

  const visibleProjectHistory = useMemo(
    () => projectHistory.filter((project) => project.id !== "demo"),
    [projectHistory],
  );

  useEffect(() => {
    let isCancelled = false;
    const cachedProjects = readCachedProjectHistory();
    if (cachedProjects) {
      setProjectHistory(cachedProjects);
      setIsProjectHistoryLoading(false);
    }

    const loadProjectHistory = async () => {
      setHistoryError("");
      try {
        const projects = await fetchProjectHistory();
        if (!isCancelled) setProjectHistory(projects);
      } catch {
        if (!isCancelled) setHistoryError("We couldn’t refresh your projects. Check your connection and try again.");
      } finally {
        if (!isCancelled) setIsProjectHistoryLoading(false);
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
          const hasActiveTasks = latestJob.tasks?.some(
            (task) => task.status === "Queued" || task.status === "Running" || task.status === "Stopping",
          );
          return (
            latestJob.overall_status === "Queued" ||
            latestJob.overall_status === "Running" ||
            latestJob.overall_status === "Stopping" ||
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
              } =>
                item !== null,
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

  // A pending upload can legitimately have no dimensions yet. Only look them
  // up when the set of projects needing metadata changes.
  const missingDimensionIds = JSON.stringify(visibleProjectHistory
    .filter(project => project.geneCount == null || project.cellCount == null)
    .map(project => project.id).sort());

  useEffect(() => {
    const controller = new AbortController();
    const ids: string[] = JSON.parse(missingDimensionIds);
    if (!ids.length) return;
    void Promise.all(ids.map(async id => {
      try {
        const response = await apiFetch(`${API_BASE}/projects/${id}/metadata`, { signal: controller.signal });
        if (!response.ok) return null;
        const { metadata } = await response.json();
        const geneCount = readOptionalDimension(metadata ?? {}, "gene");
        const cellCount = readOptionalDimension(metadata ?? {}, "cell");
        return geneCount === null && cellCount === null ? null : { id, geneCount, cellCount };
      } catch {
        return null;
      }
    })).then(rows => {
      if (controller.signal.aborted) return;
      const dimensions = new Map(rows.filter(row => row !== null).map(row => [row.id, row]));
      if (!dimensions.size) return;
      setProjectHistory(projects => projects.map(project => {
        const row = dimensions.get(project.id);
        return row ? {
          ...project,
          geneCount: project.geneCount ?? row.geneCount,
          cellCount: project.cellCount ?? row.cellCount,
        } : project;
      }));
    });
    return () => controller.abort();
  }, [missingDimensionIds]);

  const handleProjectCreated = (project: Project) => {
    setProjectHistory((currentProjects) => {
      const nextProjects = [project, ...currentProjects];
      writeCachedProjectHistory(nextProjects);
      return nextProjects;
    });
    router.push(`/projects/${project.id}`);
  };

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
    const targetProjectId = projectPendingDelete.id;
    try {
      setIsDeletingProject(true);
      setDeleteError(null);
      const response = await apiFetch(
        `${API_BASE}/projects/${targetProjectId}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setDeleteError("Failed to delete the project.");
        return;
      }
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
      }, 300);
    } catch {
      setDeleteError("Could not connect to the server.");
    } finally {
      setIsDeletingProject(false);
    }
  };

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

  useEffect(() => {
    const row = projectHistoryRowRef.current;
    if (!row) {
      const frameId = window.requestAnimationFrame(() => {
        setCanScrollProjectHistoryRight(false);
      });
      return () => window.cancelAnimationFrame(frameId);
    }

    let frameId: number | null = null;
    const scheduleScrollAffordanceUpdate = () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        updateScrollAffordance();
      });
    };

    const updateScrollAffordance = () => {
      const hasOverflow = row.scrollWidth > row.clientWidth + 1;
      const hasMoreToRight = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setCanScrollProjectHistoryRight(hasOverflow && hasMoreToRight);
    };

    scheduleScrollAffordanceUpdate();
    row.addEventListener("scroll", scheduleScrollAffordanceUpdate, { passive: true });
    window.addEventListener("resize", scheduleScrollAffordanceUpdate);

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(scheduleScrollAffordanceUpdate);
    resizeObserver?.observe(row);

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      row.removeEventListener("scroll", scheduleScrollAffordanceUpdate);
      window.removeEventListener("resize", scheduleScrollAffordanceUpdate);
      resizeObserver?.disconnect();
    };
  }, [visibleProjectHistory.length]);

  return (
    <main className="min-h-screen bg-[#f7fbff] text-slate-900">
      <section className="relative bg-[#f7fbff]">
        <div className="relative mx-auto max-w-[1180px] px-6 pb-6 pt-8 lg:px-10 lg:pb-7 lg:pt-10">
          <div className="grid gap-8 lg:grid-cols-[1fr_0.48fr] lg:items-center lg:gap-12">
            <div className="max-w-none">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.24em] text-[#1b75a6]">
                Gene regulatory network analysis
              </p>

              <h1 className="text-5xl font-bold tracking-tight text-slate-950 sm:text-6xl lg:text-[3.65rem] lg:leading-[1.02]">
                GRNScope
              </h1>

              <div className="mt-4 max-w-2xl text-[1.02rem] leading-7 text-slate-700">
                <p>
                  Infer, compare, and explore gene regulatory networks from single-cell RNA-seq data. Run multiple algorithms and inspect their predictions in one interactive workspace.
                </p>
              </div>

              <p className="mt-4 text-xs font-medium text-slate-500">
                13 GRN methods <span aria-hidden="true" className="mx-1 text-slate-300">·</span>{" "}
                Pseudotime &amp; benchmarking{" "}
                <span aria-hidden="true" className="mx-1 text-slate-300">·</span> CellOracle
                perturbation <span aria-hidden="true" className="mx-1 text-slate-300">·</span> No
                login
              </p>
            </div>

            <div className="group/demo flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition duration-200 hover:border-[#1b75a6]/30 hover:shadow-[0_12px_28px_-18px_rgba(15,23,42,0.18)]">
              <div className="border-b border-slate-100 bg-[#f5fafc] px-5 pb-3 pt-4">
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#1b75a6]">
                  Demo analysis
                </p>
                <DemoNetworkPreview className="mx-auto mt-2 w-full max-w-[20rem] transition-transform duration-300 group-hover/demo:scale-[1.015]" />
              </div>
              <Link
                href="/projects/demo"
                className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[#f2f9fc] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#1b75a6]"
              >
                <span className="min-w-0 text-sm font-bold text-slate-900">Open the demo</span>
                <span aria-hidden="true" className="shrink-0 text-[#1b75a6]">
                  <svg viewBox="0 0 16 28" className="h-4 w-2.5" fill="none">
                    <path
                      d="M2.5 3.5 12.5 14 2.5 24.5"
                      stroke="currentColor"
                      strokeWidth="2.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </Link>
              <a
                href="/samples/grnscope-sample-dataset.zip"
                download
                className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 transition-colors hover:bg-[#f2f9fc] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#1b75a6]"
              >
                <span className="text-sm font-bold text-slate-900">
                  Download sample data
                </span>
                <span aria-hidden="true" className="shrink-0 text-[#1b75a6]">
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
                    <path
                      d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#f7fbff]">
        <div className="mx-auto max-w-[1180px] border-t border-slate-200/70 px-6 pb-10 pt-6 lg:px-10 lg:pb-12">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-2xl font-bold tracking-tight text-slate-950">
              <Link
                href="/projects"
                className="group inline-flex items-center gap-2.5 transition hover:text-[#1b75a6]"
              >
                Recent projects
                <span
                  aria-hidden="true"
                  className="inline-flex text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-[#1b75a6]"
                >
                  <svg viewBox="0 0 16 28" className="h-4 w-2.5" fill="none">
                    <path
                      d="M2.5 3.5 12.5 14 2.5 24.5"
                      stroke="currentColor"
                      strokeWidth="2.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </Link>
            </h2>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[#1b75a6] px-4 text-sm font-bold text-white transition hover:bg-[#155f87] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/15"
            >
              <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
                <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span className="hidden sm:inline">New project</span>
              <span className="sm:hidden">New</span>
            </button>
          </div>

          {historyError && (
          <div role="alert" className="my-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <span>{historyError}</span>
            <button type="button" className="font-bold underline underline-offset-2" onClick={() => setHistoryReload((value) => value + 1)}>Try again</button>
          </div>
        )}

        {isProjectHistoryLoading ? (
            <HomeProjectHistoryLoading />
          ) : visibleProjectHistory.length > 0 ? (
            <div className="group/history relative mt-5">
              <div
                ref={projectHistoryRowRef}
                className="flex snap-x items-start gap-4 overflow-x-auto px-1 pb-8 pt-2"
              >
                {visibleProjectHistory.map((project) => (
                  <div key={project.id} className="w-[17.5rem] shrink-0 snap-start">
                    <ProjectCard
                      project={project}
                      onRename={handleAskRenameProject}
                      onDelete={handleAskDeleteProject}
                      onStop={handleAskStopProject}
                      variant="home"
                    />
                  </div>
                ))}
              </div>
              {canScrollProjectHistoryRight ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 mb-4 flex w-22 items-center justify-end bg-gradient-to-r from-[#f7fbff]/0 via-[#f7fbff]/55 to-[#f7fbff]/95 pr-1 opacity-0 transition-opacity duration-200 group-hover/history:opacity-100 group-focus-within/history:opacity-100"
                >
                  <span className="inline-flex h-10 w-10 translate-x-[-8px] items-center justify-center rounded-full border border-[#1b75a6]/20 bg-white/95 text-[#1b75a6] shadow-[0_10px_22px_rgba(15,23,42,0.10),0_0_0_8px_rgba(247,251,255,0.72)] transition-transform duration-200 group-hover/history:translate-x-0 group-focus-within/history:translate-x-0">
                    <svg viewBox="0 0 16 28" className="h-5 w-3" fill="none">
                      <path
                        d="M2.5 3.5 12.5 14 2.5 24.5"
                        stroke="currentColor"
                        strokeWidth="3.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </div>
              ) : null}
            </div>
          ) : historyError ? null : (
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="mt-5 block w-full rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-7 text-left text-slate-600 transition hover:border-[#1b75a6]/40 hover:bg-[#f2f9fc]/60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/15"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-base font-bold text-slate-950">Start your first analysis</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Upload an expression matrix or load the bundled sample data directly in your browser.
                  </p>
                </div>
                <span className="text-sm font-bold text-[#1b75a6]">Create project →</span>
              </div>
              <ol className="mt-4 grid gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:grid-cols-3 sm:gap-4">
                <li><strong className="font-semibold text-slate-700">1. Upload data</strong> — CSV or .h5ad expression matrix</li>
                <li><strong className="font-semibold text-slate-700">2. Select methods</strong> — BEELINE &amp; CellOracle presets</li>
                <li><strong className="font-semibold text-slate-700">3. Explore results</strong> — Networks, trajectories &amp; perturbation</li>
              </ol>
            </button>
          )}
        </div>
      </section>

      {isCreateOpen ? (
        <CreateProjectFlow
          open={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          onProjectCreated={handleProjectCreated}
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

      <RenameProjectModal
        project={projectPendingRename}
        isSaving={isRenamingProject}
        isClosing={isRenameModalClosing}
        error={renameError}
        onCancel={handleCancelRenameProject}
        onConfirm={handleConfirmRenameProject}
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
    </main>
  );
}

function HomeProjectHistoryLoading() {
  return (
    <div
      className="mt-5 rounded-[1.5rem] border border-dashed border-slate-300 bg-white px-6 py-8"
      aria-label="Loading project history"
    >
      <div className="h-5 w-44 animate-pulse rounded-full bg-slate-200" />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-4 animate-pulse rounded-full bg-slate-100" />
        <div className="h-4 animate-pulse rounded-full bg-slate-100" />
        <div className="hidden h-4 animate-pulse rounded-full bg-slate-100 lg:block" />
      </div>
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
