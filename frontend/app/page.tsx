"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { API_BASE } from "./_lib/apiConfig";
import { startPolling } from "./_lib/polling";
import { apiFetch } from "./_lib/clientIdentity";
import { MODAL_EXIT_MS } from "./_lib/motion";
import styles from "./home.module.css";
import { DemoLink, NewProjectButton } from "./_components/ProjectActions";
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
  const [showAll, setShowAll] = useState(false);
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
    router.push(`/projects/${project.id}?submitted=1`);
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

  return (
    <main className="bg-canvas text-slate-900">
      <section className={styles.hero}>
        <div className={`site-width ${styles.intro}`}>
          <div>
            <h1 className={styles.title}>
              Gene regulatory<br />
              <span className="text-brand">network analysis</span>
            </h1>
            <p className="mt-5 max-w-[29rem] text-pretty text-base leading-relaxed text-slate-600 max-md:mx-auto lg:text-lg">
              Explore how genes interact using single-cell RNA‑seq data. Compare predictions from 13 methods in one interactive workspace.
            </p>
            <div className="mt-7 flex flex-wrap gap-3 max-md:justify-center max-sm:gap-2">
              <NewProjectButton onClick={() => setIsCreateOpen(true)} />
              <DemoLink />
            </div>
            <p className="mt-3 text-dense font-medium text-slate-600">
              Free and open to all users. No registration required.
            </p>
          </div>
          <DemoNetworkPreview className={styles.preview} />
        </div>
      </section>

      <div className="site-width space-y-9 py-7 sm:py-8">
        {(historyError || visibleProjectHistory.length > 0) && (
          <section aria-label="Recent projects">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Recent projects</h2>
              <AllProjectsLink />
            </div>
            {historyError && (
              <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <span>{historyError}</span>
                <button type="button" className="font-bold underline underline-offset-2" onClick={() => setHistoryReload((value) => value + 1)}>Try again</button>
              </div>
            )}
            {visibleProjectHistory.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(showAll ? visibleProjectHistory : visibleProjectHistory.slice(0, 3)).map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    onRename={handleAskRenameProject}
                    onDelete={handleAskDeleteProject}
                    onStop={handleAskStopProject}
                    variant="home"
                  />
                ))}
              </div>
            ) : null}
            {visibleProjectHistory.length > 3 && (
              <button
                type="button"
                className="mt-2 min-h-11 text-sm font-semibold text-brand hover:underline"
                aria-expanded={showAll}
                onClick={() => setShowAll(value => !value)}
              >
                {showAll ? "Show fewer projects" : `Show all ${visibleProjectHistory.length} projects`}
              </button>
            )}
          </section>
        )}
        <section aria-label="Getting started">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {visibleProjectHistory.length ? "Resources" : "Get started"}
            </h2>
            {!visibleProjectHistory.length && !historyError && <AllProjectsLink />}
            {isProjectHistoryLoading && <span className="sr-only" role="status">Loading projects…</span>}
          </div>
          <div className="grid gap-3 md:grid-cols-3 lg:gap-5">
            {resources.map(({ title, href, detail, icon, color, download }) => {
              const className = `${styles.resource} group relative flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_4px_rgba(16,46,67,.025)] transition duration-200 hover:border-brand/35 hover:shadow-md hover:shadow-ink/5 md:block md:px-4 lg:p-6`;
              const content = (
                <>
                  <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${color}`}>
                    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {icon}
                    </svg>
                  </span>
                  <span className="block md:mt-4">
                    <span className="block pr-5 text-base font-bold tracking-tight text-ink group-hover:text-brand lg:text-lg md:pr-0">{title}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-slate-600">{detail}</span>
                  </span>
                  <svg viewBox="0 0 20 20" className="absolute right-4 top-6 size-4 text-slate-500 group-hover:text-brand md:right-6 md:top-8 md:size-5" fill="none" aria-hidden="true">
                    <path d={download ? "M10 2v11m-4-4 4 4 4-4M4 17h12" : "M3 10h14m-6-6 6 6-6 6"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </>
              );
              return download ? (
                <a key={href} href={href} className={className} download>{content}</a>
              ) : (
                <Link key={href} href={href} prefetch={href.startsWith("/help") ? false : null} className={className}>{content}</Link>
              );
            })}
          </div>
        </section>
      </div>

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

const resources = [
  {
    title: "Quick start guide",
    href: "/help#start",
    detail: "Prepare your data, run an analysis, and read the results.",
    icon: <path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14" />,
    color: "bg-brand-soft text-brand",
  },
  {
    title: "Explore algorithms",
    href: "/algorithms",
    detail: "Compare methods by input requirements, speed, and output.",
    icon: <path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5" />,
    color: "bg-teal-50 text-teal-700",
  },
  {
    title: "Download sample data",
    href: "/samples/grnscope-sample-dataset.zip",
    download: true,
    detail: "Explore 2,000 simulated cells from the BEELINE benchmark.",
    icon: <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0" /></>,
    color: "bg-indigo-50 text-indigo-700",
  },
];

function AllProjectsLink() {
  return (
    <Link href="/projects" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand hover:underline hover:underline-offset-4">
      All projects
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M3 10h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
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
