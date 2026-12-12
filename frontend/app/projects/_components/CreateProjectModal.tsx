import { RememberProjectAccess } from "../../_components/ProjectAccessPreferences";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DragEvent, ReactNode } from "react";
import type { ProjectAlgorithm } from "../page";
import AlgorithmStep from "./AlgorithmStep";
import FileNameDisplay, { formatFileNameForDisplay } from "./FileNameDisplay";
import { modalDialog } from "../../_lib/modalDialog";
import { MODAL_EXIT_MS } from "../../_lib/motion";
import { useEscapeKey } from "../../_lib/useEscapeKey";

const EMPTY_ALGORITHM_PARAMETER_VALUES: Record<string, unknown> = {};

const CELLORACLE_SPECIES_OPTIONS = [
  { value: "human", label: "Human" },
  { value: "mouse", label: "Mouse" },
  { value: "rat", label: "Rat" },
  { value: "pig", label: "Pig" },
  { value: "chicken", label: "Chicken" },
  { value: "zebrafish", label: "Zebrafish" },
  { value: "xenopus_tropicalis", label: "Xenopus tropicalis" },
  { value: "drosophila", label: "Drosophila" },
  { value: "c_elegans", label: "C. elegans" },
  { value: "s_cerevisiae", label: "S. cerevisiae" },
];

const DATASET_SPECIES_OPTIONS = [
  ...CELLORACLE_SPECIES_OPTIONS,
  { value: "other", label: "Other / Not listed" },
];

const MATRIX_STATE_OPTIONS = [
  { value: "raw", label: "Raw counts" },
  { value: "normalized", label: "Normalized" },
  { value: "log_normalized", label: "Log-normalized" },
] as const;

const CUSTOM_TF_LIST_SAMPLE = `gene_symbol,reference_gene_id
TP53,ENSG00000141510
MYC,ENSG00000136997
`;

type CellOracleHelpTopic = "base-grn" | "cluster-labels";
type CellOracleBaseGrnSource = "built-in" | "upload";
type AdvancedSection = "genes" | "inputs" | "algorithms" | "results";
export type GeneSelectionStage = "detection" | "trajectory" | "variance";

interface DatasetSummary {
  dimensions: string;
  hasPseudotime: boolean;
  hasClusterLabels?: boolean;
  hasGroundTruth: boolean;
  preprocessingSummary: string[];
}

// A small, editable "detected fact" chip. Shows the auto-detected value quietly
// and opens a popover to change it; when nothing is set yet it becomes an accent
// prompt so the user knows to confirm it. Used for species and matrix values so
// both stay lightweight but correctable — the "upload and go" path.
function EditableChip({
  value,
  options,
  onChange,
  unsetLabel,
  ariaLabel,
  displayLabel,
  title,
  detecting = false,
}: {
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  unsetLabel: string;
  ariaLabel: string;
  displayLabel?: string;
  title?: string;
  detecting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);

  // Position the menu in a portal (document.body) so it escapes the matrix
  // card's overflow-hidden and the scroll container — otherwise it gets clipped.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) setMenuPos({ top: rect.bottom + 6, left: rect.left, width: rect.width });
    };
    place();
    const handlePointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (detecting) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-500">
        <span className="h-2 w-2 animate-pulse rounded-full bg-slate-300" aria-hidden="true" />
        {unsetLabel === "Confirm values" ? "Inspecting…" : "Detecting…"}
      </span>
    );
  }

  const current = options.find((option) => option.value === value);

  return (
    <span className="inline-block max-w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-label={ariaLabel}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
          current
            ? "border-slate-200 bg-white text-slate-700 hover:border-brand/40 hover:text-brand-strong"
            : "border-brand/50 bg-brand-soft text-brand hover:bg-brand-soft"
        }`}
      >
        <span className="truncate">{displayLabel ?? (current ? current.label : unsetLabel)}</span>
        <span aria-hidden="true" className="shrink-0 text-[0.6em] opacity-70">
          ▼
        </span>
      </button>
      {open && menuPos && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: "fixed",
                top: menuPos.top,
                left: menuPos.left,
                minWidth: Math.max(menuPos.width, 176),
                zIndex: 200,
              }}
              className="max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white p-1 text-left shadow-xl shadow-slate-950/10"
            >
              {options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-sm font-medium transition ${
                    option.value === value
                      ? "bg-brand-soft text-brand-strong"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

interface CreateProjectModalProps {
  isCreateVisible: boolean;
  isCreateClosing: boolean;
  projectName: string;
  expressionFileName: string;
  isSampleLoading: boolean;
  isSampleData: boolean;
  onLoadSample: () => void;
  expressionMatrixFormat: "csv" | "h5ad";
  expressionMatrixLayer: string;
  expressionMatrixOptions: ReadonlyArray<{ value: string; label: string }>;
  expressionMatrixDimensions: string | null;
  isExpressionMatrixInspecting: boolean;
  pseudotimeFileName: string;
  groundTruthFileName: string;
  clusterLabelsFileName: string;
  matrixState: string;
  setMatrixState: (value: string) => void;
  isMatrixStateDetecting: boolean;
  datasetSpecies: string;
  isSpeciesDetecting: boolean;
  customTfListFileName: string;
  detectionThreshold: string;
  enabledGeneSelectionStages: GeneSelectionStage[];
  hvgGeneCount: string;
  geneOrderingSource: "calculate" | "upload";
  geneOrderingFileName: string;
  trajectoryPValue: string;
  trajectoryBonferroni: boolean;
  includeSignificantTFs: boolean;
  includeAllTFs: boolean;
  maxEdgesPerTarget: string;
  maxEdgesLimit: number;
  confidenceRunMode: "automatic" | "fixed";
  confidenceBootstrapRuns: string;
  confidenceRunMin: number;
  confidenceRunMax: number;
  pidcDefaultMaxGenes: number;
  sinceritiesDefaultMaxGenes: number;
  scribeDefaultMaxGenes: number;
  singeDefaultMaxGenes: number;
  grnvbemDefaultMaxGenes: number;
  grisliDefaultMaxGenes: number;
  cellOracleSpecies: string;
  cellOracleBaseGrnSource: CellOracleBaseGrnSource;
  setCellOracleBaseGrnSource: (value: CellOracleBaseGrnSource) => void;
  hasCellOracleSettingsConfigured: boolean;
  estimatePseudotime: boolean;
  onToggleEstimatePseudotime: (value: boolean) => void;
  selectedIds: string[];
  algorithmParameters: Record<string, Record<string, unknown>>;
  onApplyAlgorithmParameters: (
    algorithmId: string,
    overrides: Record<string, unknown>,
  ) => void;
  compatibleAlgorithms: ProjectAlgorithm[];
  selectedAlgorithms: ProjectAlgorithm[];
  datasetSummary: DatasetSummary;
  errors: string[];
  isSubmitting: boolean;
  algorithms: ProjectAlgorithm[];
  isLoadingAlgorithms: boolean;
  algorithmLoadError: string | null;
  onRetryAlgorithms: () => void;
  onClose: () => void;
  onStartAnalysis: () => void;
  onSelectAll: () => void;
  onToggleAlgorithm: (algorithmId: string, disabled: boolean) => void;
  setProjectName: (value: string) => void;
  setDatasetSpecies: (value: string) => void;
  setCustomTfListFile: (file: File | null) => void;
  setCustomTfListFileName: (value: string) => void;
  setDetectionThreshold: (value: string) => void;
  setEnabledGeneSelectionStages: (value: GeneSelectionStage[]) => void;
  setHvgGeneCount: (value: string) => void;
  setGeneOrderingSource: (value: "calculate" | "upload") => void;
  setGeneOrderingFile: (file: File | null) => void;
  setGeneOrderingFileName: (value: string) => void;
  setTrajectoryPValue: (value: string) => void;
  setTrajectoryBonferroni: (value: boolean) => void;
  setIncludeSignificantTFs: (value: boolean) => void;
  onExpressionMatrixLayerChange: (value: string) => void;
  setExpressionFile: (file: File | null) => void;
  setExpressionFileName: (value: string) => void;
  setPseudotimeFile: (file: File | null) => void;
  setPseudotimeFileName: (value: string) => void;
  setGroundTruthFile: (file: File | null) => void;
  setGroundTruthFileName: (value: string) => void;
  setClusterLabelsFile: (file: File | null) => void;
  setClusterLabelsFileName: (value: string) => void;
  setIncludeAllTFs: (value: boolean) => void;
  setMaxEdgesPerTarget: (value: string) => void;
  setConfidenceRunMode: (value: "automatic" | "fixed") => void;
  setConfidenceBootstrapRuns: (value: string) => void;
  setHasCellOracleSettingsConfigured: (value: boolean) => void;
  clearGroundTruthFile: () => void;
  clearClusterLabelsFile: () => void;
}

export default function CreateProjectModal({
  isCreateVisible,
  isCreateClosing,
  projectName,
  expressionFileName,
  isSampleLoading,
  isSampleData,
  onLoadSample,
  expressionMatrixFormat,
  expressionMatrixLayer,
  expressionMatrixOptions,
  expressionMatrixDimensions,
  isExpressionMatrixInspecting,
  pseudotimeFileName,
  groundTruthFileName,
  clusterLabelsFileName,
  matrixState,
  setMatrixState,
  isMatrixStateDetecting,
  datasetSpecies,
  isSpeciesDetecting,
  customTfListFileName,
  detectionThreshold,
  enabledGeneSelectionStages,
  hvgGeneCount,
  geneOrderingSource,
  geneOrderingFileName,
  trajectoryPValue,
  trajectoryBonferroni,
  includeSignificantTFs,
  includeAllTFs,
  maxEdgesPerTarget,
  maxEdgesLimit,
  confidenceRunMode,
  confidenceBootstrapRuns,
  confidenceRunMin,
  confidenceRunMax,
  pidcDefaultMaxGenes,
  sinceritiesDefaultMaxGenes,
  scribeDefaultMaxGenes,
  singeDefaultMaxGenes,
  grnvbemDefaultMaxGenes,
  grisliDefaultMaxGenes,
  cellOracleSpecies,
  cellOracleBaseGrnSource,
  setCellOracleBaseGrnSource,
  hasCellOracleSettingsConfigured,
  estimatePseudotime,
  onToggleEstimatePseudotime,
  selectedIds,
  algorithmParameters,
  onApplyAlgorithmParameters,
  compatibleAlgorithms,
  selectedAlgorithms,
  datasetSummary,
  errors,
  isSubmitting,
  algorithms,
  isLoadingAlgorithms,
  algorithmLoadError,
  onRetryAlgorithms,
  onClose,
  onStartAnalysis,
  onSelectAll,
  onToggleAlgorithm,
  setProjectName,
  setDatasetSpecies,
  setCustomTfListFile,
  setCustomTfListFileName,
  setDetectionThreshold,
  setEnabledGeneSelectionStages,
  setHvgGeneCount,
  setGeneOrderingSource,
  setGeneOrderingFile,
  setGeneOrderingFileName,
  setTrajectoryPValue,
  setTrajectoryBonferroni,
  setIncludeSignificantTFs,
  onExpressionMatrixLayerChange,
  setExpressionFile,
  setExpressionFileName,
  setPseudotimeFile,
  setPseudotimeFileName,
  setGroundTruthFile,
  setGroundTruthFileName,
  setClusterLabelsFile,
  setClusterLabelsFileName,
  setIncludeAllTFs,
  setMaxEdgesPerTarget,
  setConfidenceRunMode,
  setConfidenceBootstrapRuns,
  setHasCellOracleSettingsConfigured,
  clearGroundTruthFile,
  clearClusterLabelsFile,
}: CreateProjectModalProps) {
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSelectedDatasetRef = useRef<string | null>(null);
  const pseudotimeInputRef = useRef<HTMLInputElement | null>(null);
  const [isOutsideClosing, setIsOutsideClosing] = useState(false);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isCustomTfHelpOpen, setIsCustomTfHelpOpen] = useState(false);
  const [openAdvancedSection, setOpenAdvancedSection] =
    useState<AdvancedSection | null>(null);
  const [cellOracleHelpTopic, setCellOracleHelpTopic] = useState<CellOracleHelpTopic | null>(null);
  const [isCellOracleHelpClosing, setIsCellOracleHelpClosing] = useState(false);
  const [expandedAlgorithmId, setExpandedAlgorithmId] = useState<string | null>(null);
  const [isConfidenceStrategyOpen, setIsConfidenceStrategyOpen] = useState(false);
  const getAlgorithmContextualDefaults = useCallback(
    (algorithmId: string): Record<string, unknown> => {
      if (algorithmId === "PIDC") return { maxGenes: pidcDefaultMaxGenes };
      if (algorithmId === "SINCERITIES") return { maxGenes: sinceritiesDefaultMaxGenes };
      if (algorithmId === "SCRIBE") return { maxGenes: scribeDefaultMaxGenes };
      if (algorithmId === "SINGE") return { maxGenes: singeDefaultMaxGenes };
      if (algorithmId === "GRNVBEM") return { maxGenes: grnvbemDefaultMaxGenes };
      if (algorithmId === "GRISLI") return { maxGenes: grisliDefaultMaxGenes };
      return EMPTY_ALGORITHM_PARAMETER_VALUES;
    },
    [
      pidcDefaultMaxGenes,
      sinceritiesDefaultMaxGenes,
      scribeDefaultMaxGenes,
      singeDefaultMaxGenes,
      grnvbemDefaultMaxGenes,
      grisliDefaultMaxGenes,
    ],
  );
  const isModalClosing = isCreateClosing || isOutsideClosing;
  const hasExpressionFile = Boolean(expressionFileName);
  const hasBuiltInCellOracleSpecies = CELLORACLE_SPECIES_OPTIONS.some(
    (species) => species.value === datasetSpecies,
  );

  const selectExpressionFile = (file: File | null) => {
    if (!file && expressionFileName) {
      const previousBaseName = expressionFileName.replace(/\.csv$/i, "").trim();
      if (projectName.trim() === previousBaseName) {
        setProjectName("");
      }
      setIsCustomizeOpen(false);
      setOpenAdvancedSection(null);
    }
    setExpressionFile(file);
    setExpressionFileName(file?.name ?? "");
  };

  const handleExpressionDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const file = event.dataTransfer.files?.[0] ?? null;
    selectExpressionFile(file);
  };

  const selectPseudotimeFile = (file: File | null) => {
    setPseudotimeFile(file);
    setPseudotimeFileName(file?.name ?? "");
  };

  const selectGroundTruthFile = (file: File | null) => {
    setGroundTruthFile(file);
    setGroundTruthFileName(file?.name ?? "");
  };

  const selectClusterLabelsFile = (file: File | null) => {
    setClusterLabelsFile(file);
    setClusterLabelsFileName(file?.name ?? "");
  };

  useEffect(() => {
    if (isCreateVisible) {
      /* eslint-disable react-hooks/set-state-in-effect -- reset modal-local state on open */
      setIsOutsideClosing(false);
      setIsCustomizeOpen(false);
      setIsCustomTfHelpOpen(false);
      setOpenAdvancedSection(null);
      setCellOracleHelpTopic(null);
      setIsCellOracleHelpClosing(false);
      setExpandedAlgorithmId(null);
      setIsConfidenceStrategyOpen(false);
      setEnabledGeneSelectionStages(["detection"]);
      /* eslint-enable react-hooks/set-state-in-effect */
      autoSelectedDatasetRef.current = null;
    }
  }, [isCreateVisible, setEnabledGeneSelectionStages]);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  const handleToggleAlgorithmExpanded = useCallback((algorithmId: string) => {
    setExpandedAlgorithmId((current) => (current === algorithmId ? null : algorithmId));
  }, []);

  useEffect(() => {
    if (expandedAlgorithmId && !selectedIds.includes(expandedAlgorithmId)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- collapse when the expanded algorithm is deselected
      setExpandedAlgorithmId(null);
    }
  }, [expandedAlgorithmId, selectedIds]);

  useEffect(() => {
    if (!hasExpressionFile || isLoadingAlgorithms || compatibleAlgorithms.length === 0) {
      return;
    }

    const autoSelectKey = `${expressionFileName}:${datasetSummary.hasPseudotime ? "time" : "no-time"}`;

    if (autoSelectedDatasetRef.current === autoSelectKey) {
      return;
    }

    autoSelectedDatasetRef.current = autoSelectKey;
    // The sample comes with its own short list of quick methods.
    if (!isSampleData) onSelectAll();
  }, [
    compatibleAlgorithms.length,
    hasExpressionFile,
    datasetSummary.hasPseudotime,
    expressionFileName,
    isLoadingAlgorithms,
    isSampleData,
    onSelectAll,
  ]);

  const handleOutsideClose = () => {
    if (isModalClosing) return;

    setIsOutsideClosing(true);

    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
    }

    closeTimeoutRef.current = setTimeout(() => {
      setIsOutsideClosing(false);
      onClose();
    }, MODAL_EXIT_MS);
  };

  const handleOpenCellOracleHelp = (topic: CellOracleHelpTopic) => {
    setIsCellOracleHelpClosing(false);
    setCellOracleHelpTopic(topic);
  };

  const handleCloseCellOracleHelp = useCallback(() => {
    if (!cellOracleHelpTopic || isCellOracleHelpClosing) return;

    setIsCellOracleHelpClosing(true);

    window.setTimeout(() => {
      setCellOracleHelpTopic(null);
      setIsCellOracleHelpClosing(false);
    }, MODAL_EXIT_MS);
  }, [cellOracleHelpTopic, isCellOracleHelpClosing]);

  useEffect(() => {
    if (!cellOracleHelpTopic) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleCloseCellOracleHelp();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cellOracleHelpTopic, handleCloseCellOracleHelp]);

  // With a file chosen, only Cancel or Close discards it.
  useEscapeKey(
    isCreateVisible && !cellOracleHelpTopic && !hasExpressionFile,
    handleOutsideClose,
  );

  if (!isCreateVisible) {
    return null;
  }

  const startDisabled =
    isSubmitting ||
    !hasExpressionFile ||
    isMatrixStateDetecting ||
    !matrixState ||
    !datasetSpecies ||
    selectedAlgorithms.length === 0 ||
    isLoadingAlgorithms;

  const startHint = !hasExpressionFile
    ? "Upload an expression matrix to continue."
    : isMatrixStateDetecting
      ? "Inspecting the expression matrix…"
      : !matrixState
        ? "Choose the matrix scale under Confirm values to continue."
        : !datasetSpecies
          ? null
          : isLoadingAlgorithms
            ? "Loading compatible algorithms…"
            : selectedAlgorithms.length === 0
              ? "Select at least one algorithm to continue."
              : null;

  const cellOracleSpeciesLabel =
    CELLORACLE_SPECIES_OPTIONS.find((species) => species.value === cellOracleSpecies)?.label ??
    cellOracleSpecies;
  const cellOracleConfigLabel = hasCellOracleSettingsConfigured
    ? `${cellOracleBaseGrnSource === "built-in" ? `Built-in: ${cellOracleSpeciesLabel}` : "Custom GRN"}${
        clusterLabelsFileName ? " + labels" : ""
      }`
    : "";
  const geneSelectionSummaryItems = [
    enabledGeneSelectionStages.includes("detection")
      ? `Detection ≥${detectionThreshold || "—"}%`
      : null,
    enabledGeneSelectionStages.includes("trajectory")
      ? "Trajectory-aware"
      : null,
    enabledGeneSelectionStages.includes("variance")
      ? `Top ${hvgGeneCount || "—"} by variance`
      : null,
  ]
    .filter((label): label is string => label !== null);
  const geneSelectionSummary = geneSelectionSummaryItems.length ? (
    <InlineSummary items={geneSelectionSummaryItems} />
  ) : (
    "No gene filtering"
  );
  const optionalInputsSummaryItems = [
    groundTruthFileName ? "Ground truth uploaded" : "No ground truth",
    hasCellOracleSettingsConfigured
      ? "CellOracle configured"
      : "CellOracle not configured",
  ];
  const optionalInputsSummary = <InlineSummary items={optionalInputsSummaryItems} />;
  const unavailableAlgorithmCount = Math.max(
    0,
    algorithms.length - compatibleAlgorithms.length,
  );
  const algorithmSectionSummary = (
    <InlineSummary
      items={[`${selectedAlgorithms.length} selected`, `${unavailableAlgorithmCount} unavailable`]}
    />
  );
  const resultSettingsSummary = (
    <InlineSummary
      items={[
        `${maxEdgesPerTarget || "—"} edges per target`,
        confidenceRunMode === "fixed"
          ? `${confidenceBootstrapRuns || "—"} confidence runs`
          : "Automatic confidence",
      ]}
    />
  );

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-2 sm:px-6 sm:py-8 ${
        isModalClosing ? "animate-modal-overlay-out" : "animate-modal-overlay"
      }`}
      onClick={cellOracleHelpTopic || hasExpressionFile ? undefined : handleOutsideClose}
    >
      <div
        data-create-project-modal
        ref={modalDialog}
        role="dialog"
        aria-modal="true"
        aria-label="New project"
        className={`relative flex min-h-[20rem] max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-4rem)] w-full max-w-[48rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-2xl shadow-slate-900/20 sm:p-6 lg:p-8 ${
          isModalClosing ? "animate-modal-panel-out" : "animate-modal-panel"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
            New project
          </h2>
          <div className="-mr-2 -mt-1 flex shrink-0 items-center gap-1">
          <a
            href="/samples/grnscope-sample-dataset.zip"
            download
            aria-label="Download sample dataset"
            title="Download sample dataset"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-brand-soft hover:text-brand max-sm:h-11"
          >
            <svg viewBox="0 0 18 18" className="h-4 w-4" fill="none" aria-hidden="true">
              <path
                d="M9 2.75v8m0 0L6.25 8M9 10.75 11.75 8M3.5 14.75h11"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="hidden sm:inline">Sample dataset</span>
            <span className="sm:hidden">Sample</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 max-sm:h-11 max-sm:w-11"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
              <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          </div>
        </div>

        <div className="-mx-4 mt-3 min-h-24 flex-auto scroll-pb-6 space-y-5 overflow-y-auto overscroll-contain px-4 pb-2 sm:-mx-6 sm:mt-5 sm:px-6 lg:-mx-8 lg:px-8">
          <div>
            {expressionFileName ? (
              <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/60">
                <div className="relative min-h-28 px-4 py-4 sm:px-5">
                  <div className="min-w-0">
                    <p className="sm:pr-36 text-xs font-semibold uppercase tracking-widest text-brand">
                      Expression matrix
                      {expressionMatrixFormat === "h5ad" ? " · AnnData" : ""}
                    </p>
                    <p
                      className="mt-1 truncate sm:pr-36 text-sm font-semibold text-slate-800"
                      title={expressionFileName}
                    >
                      {formatFileNameForDisplay(expressionFileName, 42)}
                    </p>
                    {/* Keep detected facts compact and editable. Species gets a
                        lightweight required cue until the user confirms it. */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs font-medium text-slate-500">
                      {expressionMatrixDimensions !== null ? (
                        <>
                          <span className="font-semibold text-slate-600">
                            {expressionMatrixDimensions}
                          </span>
                          <span className="hidden sm:contents"><SummaryDivider /></span>
                        </>
                      ) : null}
                      <span className="relative inline-flex">
                        {!datasetSpecies && !isSpeciesDetecting ? (
                          <span
                            aria-hidden="true"
                            className="absolute -right-0.5 -top-0.5 z-10 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-slate-50"
                          />
                        ) : null}
                        <EditableChip
                          value={datasetSpecies}
                          options={DATASET_SPECIES_OPTIONS}
                          onChange={(species) => {
                            setCellOracleBaseGrnSource("built-in");
                            setDatasetSpecies(species);
                          }}
                          unsetLabel="Choose species"
                          ariaLabel="Dataset species, required"
                          detecting={isSpeciesDetecting && !datasetSpecies}
                        />
                      </span>
                      <EditableChip
                        value={matrixState}
                        options={MATRIX_STATE_OPTIONS}
                        onChange={setMatrixState}
                        unsetLabel="Confirm values"
                        ariaLabel="Matrix values"
                        detecting={isMatrixStateDetecting && !matrixState}
                      />
                      <EditableChip
                        value={pseudotimeFileName ? "upload" : "estimate"}
                        options={[
                          { value: "estimate", label: "Slingshot (automatic)" },
                          { value: "upload", label: pseudotimeFileName ? "Replace pseudotime CSV…" : "Upload pseudotime CSV…" },
                        ]}
                        onChange={(value) => {
                          if (value === "estimate") onToggleEstimatePseudotime(true);
                          else pseudotimeInputRef.current?.click();
                        }}
                        displayLabel={`Pseudotime: ${pseudotimeFileName ? formatFileNameForDisplay(pseudotimeFileName, 24) : "Slingshot"}`}
                        unsetLabel="Pseudotime: Slingshot"
                        ariaLabel="Pseudotime source"
                        title={pseudotimeFileName || "Slingshot will estimate pseudotime when the analysis starts."}
                      />
                      <input
                        ref={pseudotimeInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        aria-label="Upload pseudotime CSV"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          if (file) selectPseudotimeFile(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </div>
                    {expressionMatrixFormat === "h5ad" &&
                    expressionMatrixOptions.length > 0 ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                        <span className="font-semibold text-slate-500">
                          Matrix source
                        </span>
                        {expressionMatrixOptions.length > 1 ? (
                          <EditableChip
                            value={expressionMatrixLayer}
                            options={expressionMatrixOptions}
                            onChange={onExpressionMatrixLayerChange}
                            unsetLabel="Choose matrix"
                            ariaLabel="AnnData matrix source"
                            detecting={isExpressionMatrixInspecting}
                          />
                        ) : (
                          <span className="font-semibold text-slate-700">
                            {expressionMatrixOptions[0]?.label}
                          </span>
                        )}
                      </div>
                    ) : null}
                    {!datasetSpecies && !isSpeciesDetecting ? (
                      <p className="mt-2 text-xs font-medium leading-4 text-brand">
                        <span>
                          <span className="font-semibold">Choose a species</span>{" "}
                          to continue to analysis
                        </span>
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-4 max-sm:mt-3 max-sm:border-t max-sm:border-slate-200 max-sm:pt-3 sm:absolute sm:right-5 sm:top-4">
                    <label className="relative cursor-pointer rounded-lg text-sm font-semibold text-brand transition hover:text-brand-strong">
                      Replace
                      <input
                        type="file"
                        accept=".csv,.h5ad,text/csv,application/x-h5ad"
                        aria-label="Replace expression matrix file"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          selectExpressionFile(file);
                          event.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => selectExpressionFile(null)}
                      className="cursor-pointer text-sm font-medium text-slate-500 transition hover:text-rose-600"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {datasetSpecies === "other" ? (
                  <div className="border-t border-slate-200 bg-white/70 px-6 py-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-slate-800">
                            TF list
                          </p>
                          <CellOracleHelpButton
                            label="Transcription factor list CSV format"
                            onClick={() =>
                              setIsCustomTfHelpOpen((current) => !current)
                            }
                            expanded={isCustomTfHelpOpen}
                            controls="custom-tf-list-format"
                          />
                        </div>
                        {customTfListFileName ? (
                          <p
                            className="mt-1 max-w-[28rem] truncate text-xs font-medium text-slate-500"
                            title={customTfListFileName}
                          >
                            {formatFileNameForDisplay(customTfListFileName, 52)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {customTfListFileName ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCustomTfListFile(null);
                              setCustomTfListFileName("");
                            }}
                            className="text-xs font-semibold text-slate-500 transition hover:text-slate-800"
                          >
                            Remove
                          </button>
                        ) : null}
                        <label className="cursor-pointer rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-brand transition hover:border-brand/35 hover:bg-brand-tint">
                          {customTfListFileName ? "Replace" : "Choose CSV"}
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            className="sr-only"
                            onChange={(event) => {
                              const file = event.target.files?.[0] ?? null;
                              setCustomTfListFile(file);
                              setCustomTfListFileName(file?.name ?? "");
                              event.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                    </div>
                    {isCustomTfHelpOpen ? (
                      <div
                        id="custom-tf-list-format"
                        className="mt-3 rounded-xl border border-brand/15 bg-brand-tint px-3.5 py-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <p className="max-w-md text-xs leading-5 text-slate-600">
                            Use one TF per row.{" "}
                            <code className="font-semibold">gene_symbol</code>{" "}
                            is required;{" "}
                            <code className="font-semibold">
                              reference_gene_id
                            </code>{" "}
                            is optional.
                          </p>
                          <a
                            href={`data:text/csv;charset=utf-8,${encodeURIComponent(
                              CUSTOM_TF_LIST_SAMPLE,
                            )}`}
                            download="custom_tf_list_example.csv"
                            className="shrink-0 text-xs font-semibold text-brand transition hover:text-brand-strong"
                          >
                            Download sample
                          </a>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <label
                className="relative flex min-h-40 min-w-0 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-brand/40 bg-brand-tint/60 px-3 py-5 sm:px-6 sm:py-6 text-center transition hover:border-brand/50 hover:bg-brand-tint"
                onDragEnter={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onDrop={handleExpressionDrop}
              >
                <input
                  type="file"
                  accept=".csv,.h5ad,text/csv,application/x-h5ad"
                  aria-label="Expression matrix file, CSV or H5AD"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    selectExpressionFile(file);
                  }}
                />
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
                    <path
                      d="M12 15V4m0 0 4 4m-4-4-4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <FileNameDisplay
                    fileName=""
                    placeholder="Upload an expression matrix"
                  />
                  <span className="mt-1.5 block text-xs text-slate-500">
                    Drop a CSV or H5AD file here or browse
                    <span className="mt-1 block">CSV rows are genes and columns are cells.</span>
                  </span>
                </div>
              </label>
            )}
            {!expressionFileName ? (
              <p className="mt-3 text-center text-sm text-slate-500">
                No data yet?{" "}
                <button
                  type="button"
                  onClick={onLoadSample}
                  disabled={isSampleLoading}
                  className="cursor-pointer font-semibold text-brand transition hover:text-brand-strong hover:underline disabled:opacity-60"
                >
                  {isSampleLoading ? "Loading sample data…" : "Load sample data"}
                </button>
              </p>
            ) : null}
          </div>

          {/* Only after upload — it is auto-filled from that file, so there is
              nothing to name before one exists. */}
          {expressionFileName ? (
            <label className="block">
              <span className="text-sm font-semibold text-slate-800">
                Analysis name
              </span>
              <input
                id="projectName"
                type="text"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="Auto-filled from uploaded expression matrix"
                className="mt-1.5 w-full border-0 border-b border-slate-200 bg-transparent px-0 py-2.5 text-sm font-medium text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-500 focus:border-brand"
              />
            </label>
          ) : null}

          {hasExpressionFile ? (
            <button
              type="button"
              onClick={() => {
                if (isCustomizeOpen) setOpenAdvancedSection(null);
                setIsCustomizeOpen((previous) => !previous);
              }}
              className="inline-flex w-fit cursor-pointer items-center gap-1 py-1 text-sm font-medium text-slate-500 transition hover:text-slate-700"
              aria-expanded={isCustomizeOpen}
              aria-controls="create-project-options"
            >
              <DisclosureChevron open={isCustomizeOpen} />
              More options
            </button>
          ) : null}

          {isCustomizeOpen && (
            <div
              id="create-project-options"
              className="rounded-2xl border border-slate-200 bg-white"
            >
              <AdvancedAccordionSection
                title="Gene selection"
                summary={geneSelectionSummary}
                open={openAdvancedSection === "genes"}
                onToggle={() =>
                  setOpenAdvancedSection((current) =>
                    current === "genes" ? null : "genes",
                  )
                }
              >
                <GeneSelectionPanel
                  detectionThreshold={detectionThreshold}
                  enabledStages={enabledGeneSelectionStages}
                  hvgGeneCount={hvgGeneCount}
                  includeAllTFs={includeAllTFs}
                  geneOrderingSource={geneOrderingSource}
                  geneOrderingFileName={geneOrderingFileName}
                  pseudotimeFileName={pseudotimeFileName}
                  estimatePseudotime={estimatePseudotime}
                  trajectoryPValue={trajectoryPValue}
                  trajectoryBonferroni={trajectoryBonferroni}
                  includeSignificantTFs={includeSignificantTFs}
                  onDetectionThresholdChange={setDetectionThreshold}
                  onEnabledStagesChange={setEnabledGeneSelectionStages}
                  onHvgGeneCountChange={setHvgGeneCount}
                  onIncludeAllTFsChange={setIncludeAllTFs}
                  onGeneOrderingSourceChange={setGeneOrderingSource}
                  onGeneOrderingFileChange={(file) => {
                    setGeneOrderingFile(file);
                    setGeneOrderingFileName(file?.name ?? "");
                  }}
                  onTrajectoryPValueChange={setTrajectoryPValue}
                  onTrajectoryBonferroniChange={setTrajectoryBonferroni}
                  onIncludeSignificantTFsChange={setIncludeSignificantTFs}
                />
              </AdvancedAccordionSection>

              <AdvancedAccordionSection
                title="Optional biological inputs"
                summary={optionalInputsSummary}
                open={openAdvancedSection === "inputs"}
                onToggle={() =>
                  setOpenAdvancedSection((current) =>
                    current === "inputs" ? null : "inputs",
                  )
                }
              >
                <OptionalInputsPanel
                  datasetSpecies={datasetSpecies}
                  groundTruthFileName={groundTruthFileName}
                  cellOracleConfigLabel={cellOracleConfigLabel}
                  cellOracleBaseGrnSource={cellOracleBaseGrnSource}
                  cellOracleSpecies={cellOracleSpecies}
                  clusterLabelsFileName={clusterLabelsFileName}
                  onSelectGroundTruth={selectGroundTruthFile}
                  onClearGroundTruth={clearGroundTruthFile}
                  onActivateCellOracle={() => {
                    if (cellOracleBaseGrnSource === "built-in" && hasBuiltInCellOracleSpecies) {
                      setHasCellOracleSettingsConfigured(true);
                    }
                  }}
                  onCellOracleBaseGrnSourceChange={(value) => {
                    setCellOracleBaseGrnSource(value);
                    setHasCellOracleSettingsConfigured(value === "built-in" && hasBuiltInCellOracleSpecies);
                  }}
                  onSelectClusterLabels={(file) => {
                    if (file && cellOracleBaseGrnSource === "built-in" && hasBuiltInCellOracleSpecies) {
                      setHasCellOracleSettingsConfigured(true);
                    }
                    selectClusterLabelsFile(file);
                  }}
                  onClearClusterLabels={clearClusterLabelsFile}
                  onShowCellOracleHelp={handleOpenCellOracleHelp}
                />
              </AdvancedAccordionSection>

              <AdvancedAccordionSection
                title="Algorithms"
                summary={algorithmSectionSummary}
                open={openAdvancedSection === "algorithms"}
                onToggle={() =>
                  setOpenAdvancedSection((current) =>
                    current === "algorithms" ? null : "algorithms",
                  )
                }
              >
                <AlgorithmStep
                  algorithms={algorithms}
                  selectedIds={selectedIds}
                  datasetSummary={datasetSummary}
                  isLoadingAlgorithms={isLoadingAlgorithms}
                  algorithmLoadError={algorithmLoadError}
                  onRetryAlgorithms={onRetryAlgorithms}
                  onToggleAlgorithm={onToggleAlgorithm}
                  expandedAlgorithmId={expandedAlgorithmId}
                  onToggleAlgorithmExpanded={handleToggleAlgorithmExpanded}
                  algorithmParameters={algorithmParameters}
                  onApplyAlgorithmParameters={onApplyAlgorithmParameters}
                  getContextualDefaults={getAlgorithmContextualDefaults}
                  customizedIds={Object.keys(algorithmParameters)}
                />
              </AdvancedAccordionSection>

              <AdvancedAccordionSection
                title="Result settings"
                summary={resultSettingsSummary}
                open={openAdvancedSection === "results"}
                onToggle={() =>
                  setOpenAdvancedSection((current) =>
                    current === "results" ? null : "results",
                  )
                }
              >
                <div className="-mx-1">
                  <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="grid gap-4 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Maximum edges per target
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Keep only the strongest regulators for each target gene.
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-2">
                        <CompactNumberField
                          value={maxEdgesPerTarget}
                          onChange={(nextValue) => {
                            if (nextValue === "") {
                              setMaxEdgesPerTarget("");
                              return;
                            }
                            const parsedValue = Number(nextValue);
                            if (!Number.isInteger(parsedValue) || parsedValue < 1) return;
                            setMaxEdgesPerTarget(
                              String(Math.min(parsedValue, maxEdgesLimit)),
                            );
                          }}
                          onBlur={() => {
                            const parsed = Number(maxEdgesPerTarget.trim());
                            if (!Number.isInteger(parsed) || parsed < 1) {
                              setMaxEdgesPerTarget(String(Math.min(20, maxEdgesLimit)));
                            }
                          }}
                          min={1}
                          max={maxEdgesLimit}
                          step={1}
                          ariaLabel="Max edges per target"
                        />
                        <span className="text-xs font-medium text-slate-500">
                          edges
                        </span>
                      </span>
                    </div>
                    <section className="relative bg-white">
                      <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4">
                        <button
                          type="button"
                          onClick={() =>
                            setIsConfidenceStrategyOpen((current) => !current)
                          }
                          aria-expanded={isConfidenceStrategyOpen}
                          aria-controls="confidence-run-strategy-details"
                          className="min-w-0 cursor-pointer text-left"
                        >
                          <span className="block text-sm font-semibold text-slate-900">
                            Confidence run strategy
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-500">
                            Choose how many runs are used to estimate edge confidence.
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setIsConfidenceStrategyOpen((current) => !current)
                          }
                          aria-expanded={isConfidenceStrategyOpen}
                          aria-controls="confidence-run-strategy-details"
                          className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-right transition hover:bg-slate-50"
                        >
                          <span className="hidden text-xs font-semibold text-brand sm:block">
                            {confidenceRunMode === "fixed"
                              ? `${confidenceBootstrapRuns || "—"} runs`
                              : "Automatic"}
                          </span>
                          <span className="text-slate-500" aria-hidden="true">
                            <DisclosureChevron open={isConfidenceStrategyOpen} />
                          </span>
                        </button>
                      </div>

                      {isConfidenceStrategyOpen ? (
                        <div
                          id="confidence-run-strategy-details"
                          className="relative z-10 border-t border-slate-100 bg-slate-50/55 px-4 py-4 pl-[3.25rem]"
                        >
                          <div
                            role="radiogroup"
                            aria-label="Confidence run strategy"
                            className="flex flex-wrap items-center gap-x-7 gap-y-3"
                          >
                            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                              <input
                                type="radio"
                                name="confidence-run-mode"
                                checked={confidenceRunMode === "automatic"}
                                onChange={() => setConfidenceRunMode("automatic")}
                                className="h-4 w-4 accent-brand"
                              />
                              Automatic
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                              <input
                                type="radio"
                                name="confidence-run-mode"
                                checked={confidenceRunMode === "fixed"}
                                onChange={() => setConfidenceRunMode("fixed")}
                                className="h-4 w-4 accent-brand"
                              />
                              Fixed number
                            </label>
                          </div>

                          <div className="mt-4 grid min-h-[5rem] items-center gap-3 border-t border-slate-200/70 pt-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                            {confidenceRunMode === "automatic" ? (
                              <div>
                                <p className="text-xs leading-5 text-slate-500">
                                  Starts with 2 runs and compares consecutive aggregate rankings using Spearman correlation (ρ).
                                </p>
                                <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
                                  Stops after two consecutive comparisons have ρ &gt; 0.95 (earliest after 3 runs); otherwise continues up to 50 runs.
                                </p>
                              </div>
                            ) : (
                              <div>
                                <p className="text-xs leading-5 text-slate-500">
                                  Run exactly the selected number of confidence runs.
                                </p>
                                <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">
                                  Allowed range: {confidenceRunMin}–{confidenceRunMax} runs.
                                </p>
                              </div>
                            )}

                            {confidenceRunMode === "fixed" ? (
                              <span className="inline-flex items-center gap-2">
                                <CompactNumberField
                                  value={confidenceBootstrapRuns}
                                  onChange={(nextValue) => {
                                    if (nextValue === "") {
                                      setConfidenceBootstrapRuns("");
                                      return;
                                    }
                                    if (!/^\d+$/.test(nextValue)) return;
                                    // Keep intermediate values such as "1" so
                                    // users can type "10" before blur enforces
                                    // the allowed 2–50 range.
                                    setConfidenceBootstrapRuns(nextValue);
                                  }}
                                  onBlur={() => {
                                    const parsed = Number(confidenceBootstrapRuns.trim());
                                    if (
                                      !Number.isInteger(parsed) ||
                                      parsed < confidenceRunMin
                                    ) {
                                      setConfidenceBootstrapRuns(String(confidenceRunMin));
                                    } else if (parsed > confidenceRunMax) {
                                      setConfidenceBootstrapRuns(String(confidenceRunMax));
                                    }
                                  }}
                                  min={confidenceRunMin}
                                  max={confidenceRunMax}
                                  step={1}
                                  ariaLabel="Fixed confidence runs"
                                />
                                <span className="text-xs font-medium text-slate-500">
                                  runs
                                </span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </section>
                  </div>
                </div>
              </AdvancedAccordionSection>
            </div>
          )}

          {errors.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
              <p className="text-sm font-bold text-rose-700">
                Please fix the following:
              </p>
              <ul className="mt-3 space-y-2 text-sm text-rose-700">
                {errors.map((error, index) => (
                  <li key={index}>• {error}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="-mx-4 -mb-4 mt-3 grid shrink-0 grid-cols-[auto_1fr] items-center gap-3 border-t border-slate-200 bg-white px-4 py-4 max-sm:[&>label]:col-span-2 max-sm:[&>p]:col-span-2 sm:-mx-6 sm:-mb-6 sm:mt-5 sm:grid-cols-[1fr_auto_auto] sm:px-6 sm:[&>label]:col-span-3 lg:-mx-8 lg:-mb-8 lg:px-8">
          <RememberProjectAccess />
          {/* Say why Start is unavailable, or summarize what will run. */}
          {!isSubmitting && startHint ? (
            <p className="mr-auto text-xs font-medium text-slate-500">
              {startHint}
            </p>
          ) : !isSubmitting && hasExpressionFile && selectedAlgorithms.length > 0 ? (
            <p className="mr-auto text-xs font-medium text-slate-500 tabular-nums">
              {selectedAlgorithms.length}{" "}
              {selectedAlgorithms.length === 1 ? "method" : "methods"} ·{" "}
              {confidenceRunMode === "fixed"
                ? `${confidenceBootstrapRuns || "—"} confidence runs`
                : "Automatic confidence"}
              {groundTruthFileName ? " · Benchmark included" : ""}
            </p>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            className="grn-action grn-action-secondary sm:col-start-2"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onStartAnalysis}
            disabled={startDisabled}
            className="grn-action grn-action-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Uploading dataset..." : "Start analysis"}
          </button>
        </div>
      </div>

      <CellOracleHelpModal
        topic={cellOracleHelpTopic}
        isClosing={isCellOracleHelpClosing}
        onClose={handleCloseCellOracleHelp}
      />
    </div>
  );
}

function DisclosureChevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className={`h-4 w-4 transition-transform duration-200 ${
        open ? "rotate-0" : "-rotate-90"
      }`}
      aria-hidden="true"
    >
      <path
        d="m6 8 4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SummaryDivider() {
  return (
    <span
      className="mx-2 inline-block h-3 w-px align-middle bg-slate-300"
      aria-hidden="true"
    />
  );
}

function InlineSummary({ items }: { items: ReactNode[] }) {
  return (
    <>
      {items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 ? <SummaryDivider /> : null}
          <span>{item}</span>
        </Fragment>
      ))}
    </>
  );
}

function AdvancedAccordionSection({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className={`relative border-b border-slate-200 bg-white first:rounded-t-2xl first:[&>button]:rounded-t-2xl last:rounded-b-2xl last:border-b-0 ${
        open
          ? "last:[&>div]:rounded-b-2xl"
          : "last:[&>button]:rounded-b-2xl"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        className={`flex w-full cursor-pointer items-center justify-between gap-5 px-5 py-4 text-left transition hover:bg-slate-50/70 ${
          open
            ? "sticky top-0 z-20 bg-white/95 backdrop-blur-sm"
            : "bg-white"
        }`}
        aria-expanded={open}
      >
        <span className="min-w-0">
          <span className="block text-base font-bold text-slate-950">{title}</span>
          <span className="mt-1 block truncate text-dense font-medium text-slate-500">
            {summary}
          </span>
        </span>
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xl leading-none text-slate-500 transition ${
            open ? "bg-brand-tint text-brand" : ""
          }`}
          aria-hidden="true"
        >
          <DisclosureChevron open={open} />
        </span>
      </button>
      {open ? <div className="border-t border-slate-100 px-5 py-5">{children}</div> : null}
    </section>
  );
}

function OptionalInputsPanel({
  datasetSpecies,
  groundTruthFileName,
  cellOracleConfigLabel,
  cellOracleBaseGrnSource,
  cellOracleSpecies,
  clusterLabelsFileName,
  onSelectGroundTruth,
  onClearGroundTruth,
  onActivateCellOracle,
  onCellOracleBaseGrnSourceChange,
  onSelectClusterLabels,
  onClearClusterLabels,
  onShowCellOracleHelp,
}: {
  datasetSpecies: string;
  groundTruthFileName: string;
  cellOracleConfigLabel: string;
  cellOracleBaseGrnSource: CellOracleBaseGrnSource;
  cellOracleSpecies: string;
  clusterLabelsFileName: string;
  onSelectGroundTruth: (file: File | null) => void;
  onClearGroundTruth: () => void;
  onActivateCellOracle: () => void;
  onCellOracleBaseGrnSourceChange: (value: CellOracleBaseGrnSource) => void;
  onSelectClusterLabels: (file: File | null) => void;
  onClearClusterLabels: () => void;
  onShowCellOracleHelp: (topic: CellOracleHelpTopic) => void;
}) {
  return (
    <div className="-mx-1">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <GroundTruthInputRow
          fileName={groundTruthFileName}
          onSelect={onSelectGroundTruth}
          onClear={onClearGroundTruth}
        />

        <CellOracleInputRow
          datasetSpecies={datasetSpecies}
          configLabel={cellOracleConfigLabel}
          baseGrnSource={cellOracleBaseGrnSource}
          cellOracleSpecies={cellOracleSpecies}
          clusterLabelsFileName={clusterLabelsFileName}
          onActivate={onActivateCellOracle}
          onBaseGrnSourceChange={onCellOracleBaseGrnSourceChange}
          onSelectClusterLabels={onSelectClusterLabels}
          onClearClusterLabels={onClearClusterLabels}
          onShowHelp={onShowCellOracleHelp}
        />
      </div>
    </div>
  );
}

function FileDropZone({
  fileName,
  fileLabel,
  accept,
  onSelect,
}: {
  fileName: string;
  fileLabel: string;
  accept: string;
  onSelect: (file: File | null) => void;
}) {
  const [isDragActive, setIsDragActive] = useState(false);

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
    onSelect(event.dataTransfer.files?.[0] ?? null);
  };

  return (
    <label
      className={`flex min-h-24 cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition ${
        isDragActive
          ? "border-brand bg-brand-soft shadow-sm"
          : "border-brand/30 bg-white hover:border-brand/55 hover:bg-brand-tint"
      }`}
      onDragEnter={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragActive(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsDragActive(false);
        }
      }}
      onDrop={handleDrop}
    >
      <input
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(event) => {
          onSelect(event.target.files?.[0] ?? null);
          event.currentTarget.value = "";
        }}
      />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" aria-hidden="true">
          <path
            d="M12 15V4m0 0 4 4m-4-4-4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="min-w-0 text-left">
        <span
          className={`block truncate text-sm font-semibold ${
            fileName ? "text-[#178a62]" : "text-slate-700"
          }`}
          title={fileName || undefined}
        >
          {fileName ? formatFileNameForDisplay(fileName, 42) : `Drop ${fileLabel} here`}
        </span>
        <span className="mt-0.5 block text-xs font-medium text-slate-500">
          {fileName ? "Drop a new file to replace it, or click to browse" : "or click to browse"}
        </span>
      </span>
    </label>
  );
}

function GroundTruthInputRow({
  fileName,
  onSelect,
  onClear,
}: {
  fileName: string;
  onSelect: (file: File | null) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const compactFileName = formatFileNameForDisplay(fileName, 28);

  return (
    <section className="border-t border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="grid w-full cursor-pointer gap-3 px-4 py-4 text-left transition hover:bg-slate-50/70 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        aria-expanded={open}
      >
        <span>
          <span className="block text-sm font-semibold text-slate-900">
            Ground-truth network
          </span>
          <span className="mt-1 block text-sm leading-5 text-slate-500">
            Enables benchmark evaluation of inferred edges.
          </span>
        </span>
        <span className="flex min-w-0 items-center justify-end gap-2">
          <span
            className={`max-w-56 truncate text-xs font-semibold ${
              fileName ? "text-brand" : "text-slate-500"
            }`}
            title={fileName || "Not provided"}
          >
            {fileName ? compactFileName : "Not provided"}
          </span>
          <span
            className={`text-slate-500 transition ${
              open ? "text-brand" : ""
            }`}
            aria-hidden="true"
          >
            <DisclosureChevron open={open} />
          </span>
        </span>
      </button>

      {open ? (
        <div className="border-t border-slate-100 bg-slate-50/55 px-4 py-4 pl-[3.25rem]">
          <div>
            <span>
              <span className="block text-sm font-semibold text-slate-800">
                Reference edges
              </span>
              <span className="mt-1 block text-xs leading-5 text-slate-500">
                CSV with regulator and target columns. Sign or effect is optional.
              </span>
            </span>
          </div>

          <div className="mt-3 flex items-stretch gap-2">
            <div className="min-w-0 flex-1">
              <FileDropZone
                fileName={fileName}
                fileLabel="reference edges CSV"
                accept=".csv,text/csv"
                onSelect={onSelect}
              />
            </div>
            {fileName ? (
              <button
                type="button"
                onClick={onClear}
                className="shrink-0 self-center px-2 text-xs font-semibold text-slate-500 transition hover:text-rose-600"
              >
                Remove
              </button>
            ) : null}
          </div>

        </div>
      ) : null}
    </section>
  );
}

function CellOracleInputRow({
  datasetSpecies,
  configLabel,
  baseGrnSource,
  cellOracleSpecies,
  clusterLabelsFileName,
  onActivate,
  onBaseGrnSourceChange,
  onSelectClusterLabels,
  onClearClusterLabels,
  onShowHelp,
}: {
  datasetSpecies: string;
  configLabel: string;
  baseGrnSource: CellOracleBaseGrnSource;
  cellOracleSpecies: string;
  clusterLabelsFileName: string;
  onActivate: () => void;
  onBaseGrnSourceChange: (value: CellOracleBaseGrnSource) => void;
  onSelectClusterLabels: (file: File | null) => void;
  onClearClusterLabels: () => void;
  onShowHelp: (topic: CellOracleHelpTopic) => void;
}) {
  const [open, setOpen] = useState(false);
  const clusterLabelsInputRef = useRef<HTMLInputElement | null>(null);
  const isBuiltInGrn = baseGrnSource === "built-in";
  const hasBuiltInSpecies = CELLORACLE_SPECIES_OPTIONS.some(
    (species) => species.value === datasetSpecies,
  );

  return (
    <section className="border-t border-slate-200">
      <button
        type="button"
        onClick={() => {
          if (!open) {
            onActivate();
          }
          setOpen((current) => !current);
        }}
        className="grid w-full cursor-pointer gap-3 px-4 py-4 text-left transition hover:bg-slate-50/70 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        aria-expanded={open}
      >
        <span>
          <span className="block text-sm font-semibold text-slate-900">
            CellOracle inputs
          </span>
          <span className="mt-1 block text-sm leading-5 text-slate-500">
            Species, prior-network, and cell-grouping settings.
          </span>
        </span>
        <span className="flex min-w-0 items-center justify-end gap-2">
          <span
            className={`max-w-56 truncate text-xs font-semibold ${
              configLabel ? "text-brand" : "text-slate-500"
            }`}
            title={configLabel || "Not configured"}
          >
            {configLabel || "Not configured"}
          </span>
          <span
            className={`text-slate-500 transition ${
              open ? "text-brand" : ""
            }`}
            aria-hidden="true"
          >
            <DisclosureChevron open={open} />
          </span>
        </span>
      </button>

      {open ? (
        <div className="border-t border-slate-100 bg-slate-50/55 px-4 py-4 pl-[3.25rem]">
          <div className="inline-flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-800">
              Base GRN source
            </p>
            <CellOracleHelpButton
              label="Base GRN CSV format"
              onClick={() => onShowHelp("base-grn")}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-7 gap-y-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="radio"
                name="celloracle-base-grn-source"
                checked={isBuiltInGrn}
                onChange={() => onBaseGrnSourceChange("built-in")}
                className="h-4 w-4 accent-brand"
              />
              Built-in GRN
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="radio"
                name="celloracle-base-grn-source"
                checked={!isBuiltInGrn}
                onChange={() => onBaseGrnSourceChange("upload")}
                className="h-4 w-4 accent-brand"
              />
              Upload GRN
            </label>
          </div>

          {isBuiltInGrn ? (
            <label className="mt-4 grid gap-2 border-t border-slate-200/70 pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,0.85fr)] sm:items-center sm:gap-5">
              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  CellOracle species
                </span>
                <span className="mt-1 block text-xs leading-5 text-slate-500">
                  {hasBuiltInSpecies
                    ? "Inherited from the dataset species selected above."
                    : "Choose a supported dataset species above to use a built-in GRN."}
                </span>
              </span>
              <span className="flex items-center border-b border-slate-200 py-2 transition focus-within:border-brand">
                <select
                  value={hasBuiltInSpecies ? cellOracleSpecies : ""}
                  disabled
                  aria-label="CellOracle species inherited from dataset"
                  className="w-full appearance-none bg-transparent pr-7 text-sm font-medium text-slate-500 outline-none disabled:cursor-not-allowed"
                >
                  {!hasBuiltInSpecies ? <option value="">No matching built-in GRN</option> : null}
                  {CELLORACLE_SPECIES_OPTIONS.map((species) => (
                    <option key={species.value} value={species.value}>
                      {species.label}
                    </option>
                  ))}
                </select>
                <span
                  className="-ml-5 text-sm text-slate-500"
                  aria-hidden="true"
                >
                  ▾
                </span>
              </span>
            </label>
          ) : (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4">
              <span className="text-xs font-medium text-slate-500">
                Custom base GRN upload is not available yet.
              </span>
              <button
                type="button"
                disabled
                className="cursor-not-allowed rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-500"
              >
                Coming soon
              </button>
            </div>
          )}

          <div className="mt-4 border-t border-slate-200/70 pt-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div>
                <div className="inline-flex items-center gap-2">
                  <p className="text-sm font-semibold text-slate-800">
                    Cell grouping
                  </p>
                  <CellOracleHelpButton
                    label="Cluster labels CSV format"
                    onClick={() => onShowHelp("cluster-labels")}
                  />
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Optional labels for cluster-specific networks.
                </p>
              </div>
              <input
                ref={clusterLabelsInputRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  onSelectClusterLabels(file);
                  event.currentTarget.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => clusterLabelsInputRef.current?.click()}
                className="cursor-pointer rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-brand transition hover:border-brand/30 hover:bg-brand-tint"
              >
                {clusterLabelsFileName ? "Replace" : "Choose CSV"}
              </button>
            </div>

            {clusterLabelsFileName ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3">
                <span
                  className="min-w-0 truncate text-xs font-semibold text-[#178a62]"
                  title={clusterLabelsFileName}
                >
                  {formatFileNameForDisplay(clusterLabelsFileName, 46)}
                </span>
                <button
                  type="button"
                  onClick={onClearClusterLabels}
                  className="text-xs font-semibold text-slate-500 transition hover:text-rose-600"
                >
                  Remove
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function GeneSelectionPanel({
  detectionThreshold,
  enabledStages,
  hvgGeneCount,
  includeAllTFs,
  geneOrderingSource,
  geneOrderingFileName,
  pseudotimeFileName,
  estimatePseudotime,
  trajectoryPValue,
  trajectoryBonferroni,
  includeSignificantTFs,
  onDetectionThresholdChange,
  onEnabledStagesChange,
  onHvgGeneCountChange,
  onIncludeAllTFsChange,
  onGeneOrderingSourceChange,
  onGeneOrderingFileChange,
  onTrajectoryPValueChange,
  onTrajectoryBonferroniChange,
  onIncludeSignificantTFsChange,
}: {
  detectionThreshold: string;
  enabledStages: GeneSelectionStage[];
  hvgGeneCount: string;
  includeAllTFs: boolean;
  geneOrderingSource: "calculate" | "upload";
  geneOrderingFileName: string;
  pseudotimeFileName: string;
  estimatePseudotime: boolean;
  trajectoryPValue: string;
  trajectoryBonferroni: boolean;
  includeSignificantTFs: boolean;
  onDetectionThresholdChange: (value: string) => void;
  onEnabledStagesChange: (value: GeneSelectionStage[]) => void;
  onHvgGeneCountChange: (value: string) => void;
  onIncludeAllTFsChange: (value: boolean) => void;
  onGeneOrderingSourceChange: (value: "calculate" | "upload") => void;
  onGeneOrderingFileChange: (file: File | null) => void;
  onTrajectoryPValueChange: (value: string) => void;
  onTrajectoryBonferroniChange: (value: boolean) => void;
  onIncludeSignificantTFsChange: (value: boolean) => void;
}) {
  const [expandedStage, setExpandedStage] =
    useState<GeneSelectionStage | null>(null);
  const [isFilteringRulesOpen, setIsFilteringRulesOpen] = useState(false);
  const [isGeneOrderingHelpOpen, setIsGeneOrderingHelpOpen] = useState(false);
  const stageOrder: GeneSelectionStage[] = [
    "detection",
    "trajectory",
    "variance",
  ];

  const toggleStage = (stage: GeneSelectionStage) => {
    const isEnabled = enabledStages.includes(stage);
    const nextStages = isEnabled
      ? enabledStages.filter((item) => item !== stage)
      : stageOrder.filter((item) => item === stage || enabledStages.includes(item));

    onEnabledStagesChange(nextStages);
    setExpandedStage((current) => {
      if (!isEnabled) return stage;
      return current === stage ? null : current;
    });
  };

  const hasPseudotimeSource = Boolean(pseudotimeFileName) || estimatePseudotime;

  return (
    <div className="-mx-1">
      <div className="relative overflow-hidden rounded-xl border border-slate-200">
        <span
          aria-hidden="true"
          className="absolute bottom-12 left-[1.625rem] top-12 w-px bg-slate-200"
        />

        <GeneSelectionStageRow
          number={1}
          title="Detection filtering"
          description="Remove genes detected in too few cells."
          summary={`≥${detectionThreshold || "—"}% of cells`}
          enabled={enabledStages.includes("detection")}
          expanded={expandedStage === "detection"}
          onToggleEnabled={() => toggleStage("detection")}
          onToggleExpanded={() =>
            setExpandedStage((current) =>
              current === "detection" ? null : "detection",
            )
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-800">
                Detection threshold
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Keep genes detected in at least this percentage of cells.
              </p>
            </div>
            <span className="inline-flex items-center gap-2">
              <CompactNumberField
                value={detectionThreshold}
                onChange={onDetectionThresholdChange}
                min={1}
                max={100}
                step={1}
                ariaLabel="Detection threshold percentage"
              />
              <span className="text-xs font-medium text-slate-500">
                % of cells
              </span>
            </span>
          </div>
        </GeneSelectionStageRow>

        <GeneSelectionStageRow
          number={2}
          title="Trajectory-aware filtering"
          description="Keep genes associated with progression along pseudotime."
          summary={
            <InlineSummary
              items={[
                `p ≤ ${trajectoryPValue || "—"}`,
                ...(trajectoryBonferroni ? ["corrected"] : []),
              ]}
            />
          }
          enabled={enabledStages.includes("trajectory")}
          expanded={expandedStage === "trajectory"}
          onToggleEnabled={() => toggleStage("trajectory")}
          onToggleExpanded={() =>
            setExpandedStage((current) =>
              current === "trajectory" ? null : "trajectory",
            )
          }
        >
          <div role="radiogroup" aria-labelledby="gene-ordering-source-label">
            <div className="flex items-center gap-2">
              <p
                id="gene-ordering-source-label"
                className="text-sm font-semibold text-slate-800"
              >
                Gene ordering
              </p>
              <CellOracleHelpButton
                label="Gene ordering CSV format"
                onClick={() => setIsGeneOrderingHelpOpen((current) => !current)}
                expanded={isGeneOrderingHelpOpen}
                controls="gene-ordering-format-help"
              />
            </div>

            {isGeneOrderingHelpOpen ? (
              <div
                id="gene-ordering-format-help"
                role="region"
                aria-label="Gene ordering CSV format"
                className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-600"
              >
                <p>
                  Use one row per gene, with columns in this order:
                </p>
                <ol className="list-decimal space-y-1 pl-4">
                  <li><strong className="font-semibold text-slate-800">gene</strong>: the gene identifier used in your expression matrix.</li>
                  <li><strong className="font-semibold text-slate-800">p_val</strong>: the gene&apos;s p-value for association with pseudotime, from 0 to 1.</li>
                  <li><strong className="font-semibold text-slate-800">variance</strong> (optional): a non-negative numeric value.</li>
                </ol>
                <div>
                  <p className="font-semibold text-slate-800">Example CSV</p>
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-6 text-slate-700">{`gene,p_val,variance
GATA4,0.001,2.5
SOX9,0.02,1.25
NR5A1,0.05,0.8`}</pre>
                </div>
                <p>
                  Replace the example genes with your own identifiers. Gene names must be unique;
                  genes absent from the expression matrix are ignored. A header is recommended,
                  but headerless files are also accepted. You can omit the variance column.
                </p>
                <p>
                  Don&apos;t have this file? Choose <strong className="font-semibold text-slate-800">Calculate from pseudotime</strong> instead.
                </p>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap items-start gap-x-7 gap-y-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="radio"
                  name="gene-ordering-source"
                  value="upload"
                  checked={geneOrderingSource === "upload"}
                  onChange={() => onGeneOrderingSourceChange("upload")}
                  className="h-4 w-4 accent-brand"
                />
                Upload gene-ordering CSV
              </label>
              <label className="flex max-w-md cursor-pointer items-start gap-2 text-slate-700">
                <input
                  type="radio"
                  name="gene-ordering-source"
                  value="calculate"
                  checked={geneOrderingSource === "calculate"}
                  onChange={() => {
                    if (geneOrderingFileName) {
                      onGeneOrderingFileChange(null);
                    }
                    onGeneOrderingSourceChange("calculate");
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                />
                <span>
                  <span className="block text-sm font-medium">
                    Calculate from pseudotime
                  </span>
                </span>
              </label>
            </div>
          </div>

          {geneOrderingSource === "calculate" ? (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                hasPseudotimeSource
                  ? "border-emerald-200 bg-emerald-50/70"
                  : "border-amber-200 bg-amber-50/70"
              }`}
            >
              <div className="min-w-0">
                <p
                  className={`text-xs font-bold ${
                    hasPseudotimeSource ? "text-emerald-800" : "text-amber-800"
                  }`}
                >
                  {hasPseudotimeSource && estimatePseudotime
                    ? "Will be calculated at start"
                    : hasPseudotimeSource
                      ? "Ready to calculate"
                      : "Pseudotime required"}
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-600">
                  {pseudotimeFileName
                    ? "Uses the uploaded pseudotime file."
                    : estimatePseudotime
                      ? "Slingshot will estimate pseudotime when the analysis starts."
                      : "Choose a pseudotime source beside the expression matrix."}
                </p>
              </div>
            </div>
          ) : null}

          {geneOrderingSource === "upload" ? (
            <div className="mt-4 border-t border-slate-200/70 pt-4">
              <div className="flex items-stretch gap-2">
                <div className="min-w-0 flex-1">
                  <FileDropZone
                    fileName={geneOrderingFileName}
                    fileLabel="gene-ordering CSV"
                    accept=".csv,text/csv"
                    onSelect={(file) => {
                      onGeneOrderingSourceChange("upload");
                      onGeneOrderingFileChange(file);
                    }}
                  />
                </div>
                {geneOrderingFileName ? (
                  <button
                    type="button"
                    onClick={() => onGeneOrderingFileChange(null)}
                    className="self-center text-xs font-semibold text-slate-500 transition hover:text-rose-600"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="mt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsFilteringRulesOpen((current) => !current)}
              aria-expanded={isFilteringRulesOpen}
              aria-controls="trajectory-filtering-rules"
              className="grid w-full cursor-pointer gap-2 py-3 text-left sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center"
            >
              <span className="text-sm font-semibold text-slate-800">
                Filtering rules
              </span>
              <span className="flex min-w-0 items-center justify-between gap-3">
                <span className="truncate text-xs font-semibold text-slate-500">
                  <InlineSummary
                    items={[
                      `p ≤ ${trajectoryPValue || "—"}`,
                      ...(trajectoryBonferroni ? ["Bonferroni"] : []),
                      ...(enabledStages.includes("variance") && includeSignificantTFs
                        ? ["significant TFs prioritized"]
                        : []),
                    ]}
                  />
                </span>
                <span
                  className="shrink-0 text-slate-500"
                  aria-hidden="true"
                >
                  <DisclosureChevron open={isFilteringRulesOpen} />
                </span>
              </span>
            </button>

            {isFilteringRulesOpen ? (
              <div
                id="trajectory-filtering-rules"
                className="ml-2 space-y-4 border-l-2 border-brand/15 bg-white/45 py-4 pl-5 pr-2"
              >
                <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
                  <span className="text-xs font-semibold text-slate-600">
                    Significance threshold
                  </span>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600">
                      <span aria-hidden="true">p ≤</span>
                      <CompactNumberField
                        value={trajectoryPValue}
                        onChange={onTrajectoryPValueChange}
                        min={0}
                        max={1}
                        step={0.001}
                        ariaLabel="P-value threshold"
                      />
                    </span>
                    <PreprocessingToggle
                      label="Apply Bonferroni correction"
                      enabled={trajectoryBonferroni}
                      compact
                      onToggle={() =>
                        onTrajectoryBonferroniChange(!trajectoryBonferroni)
                      }
                    />
                  </div>
                </div>

                {enabledStages.includes("variance") ? (
                  <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
                    <span className="text-xs font-semibold text-slate-600">
                      TF priority
                    </span>
                    <PreprocessingToggle
                      label="Prioritize significant TFs within the variable-gene limit"
                      enabled={includeSignificantTFs}
                      compact
                      onToggle={() =>
                        onIncludeSignificantTFsChange(!includeSignificantTFs)
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </GeneSelectionStageRow>

        <GeneSelectionStageRow
          number={3}
          title="Variable-gene selection"
          description="Rank the remaining genes by variance and keep the top set."
          summary={
            <InlineSummary
              items={[
                `Top ${hvgGeneCount || "—"} total`,
                ...(includeAllTFs ? ["known TFs prioritized"] : []),
              ]}
            />
          }
          enabled={enabledStages.includes("variance")}
          expanded={expandedStage === "variance"}
          last
          onToggleEnabled={() => toggleStage("variance")}
          onToggleExpanded={() =>
            setExpandedStage((current) =>
              current === "variance" ? null : "variance",
            )
          }
        >
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
              <span className="text-sm font-semibold text-slate-800">
                Genes to retain
              </span>
              <span className="inline-flex items-center gap-2">
                <CompactNumberField
                  value={hvgGeneCount}
                  onChange={onHvgGeneCountChange}
                  min={1}
                  step={1}
                  ariaLabel="Genes to retain"
                />
                <span className="text-xs font-medium text-slate-500">
                  genes
                </span>
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center">
              <span className="text-sm font-semibold text-slate-800">
                TF retention
              </span>
              <PreprocessingToggle
                label="Prioritize known TFs within this total"
                enabled={includeAllTFs}
                onToggle={() => onIncludeAllTFsChange(!includeAllTFs)}
              />
            </div>
          </div>
        </GeneSelectionStageRow>
      </div>
    </div>
  );
}

function GeneSelectionStageRow({
  number,
  title,
  description,
  summary,
  enabled,
  expanded,
  last = false,
  onToggleEnabled,
  onToggleExpanded,
  children,
}: {
  number: number;
  title: string;
  description: string;
  summary: ReactNode;
  enabled: boolean;
  expanded: boolean;
  last?: boolean;
  onToggleEnabled: () => void;
  onToggleExpanded: () => void;
  children: ReactNode;
}) {
  const panelId = `gene-selection-stage-${number}`;

  return (
    <section
      className={`${last ? "" : "border-b border-slate-200"} relative bg-white`}
    >
      <div className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-4">
        <label className="relative flex cursor-pointer items-center">
          <input
            type="checkbox"
            checked={enabled}
            onChange={onToggleEnabled}
            className="peer sr-only"
            aria-label={`Enable ${title}`}
          />
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border transition peer-focus-visible:ring-4 peer-focus-visible:ring-brand/15 ${
              enabled
                ? "border-brand bg-brand"
                : "border-slate-300 bg-white"
            }`}
            aria-hidden="true"
          >
            {enabled ? (
              <svg
                viewBox="0 0 16 16"
                aria-hidden="true"
                className="h-3.5 w-3.5"
              >
                <path
                  d="M3.4 8.1 6.5 11.2 12.8 4.8"
                  fill="none"
                  stroke="white"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </span>
        </label>

        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-controls={panelId}
          className="min-w-0 cursor-pointer text-left"
        >
          <span className="block text-sm font-semibold text-slate-900">
            {title}
          </span>
          <span className="mt-1 block text-xs leading-5 text-slate-500">
            {description}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-controls={panelId}
          className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-right transition hover:bg-slate-50"
        >
          <span
            className={`hidden text-xs font-semibold sm:block ${
              enabled ? "text-brand" : "text-slate-500"
            }`}
          >
            {enabled ? summary : "Off"}
          </span>
          <span
            className="text-slate-500"
            aria-hidden="true"
          >
            <DisclosureChevron open={expanded} />
          </span>
        </button>
      </div>

      {expanded ? (
        <div
          id={panelId}
          className="relative z-10 border-t border-slate-100 bg-slate-50/55 px-4 py-4 pl-[3.25rem]"
        >
          <fieldset
            disabled={!enabled}
            className={
              enabled
                ? ""
                : "pointer-events-none opacity-45 grayscale-[20%]"
            }
          >
            {children}
          </fieldset>
        </div>
      ) : null}
    </section>
  );
}

function CompactNumberField({
  value,
  onChange,
  onBlur,
  min,
  max,
  step = 1,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel: string;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      value={value}
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      className="w-24 rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-sm font-semibold text-slate-900 outline-none transition [appearance:textfield] focus:border-brand/50 focus:ring-4 focus:ring-brand/10 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
    />
  );
}


function CellOracleHelpButton({
  label,
  onClick,
  expanded,
  controls,
}: {
  label: string;
  onClick: () => void;
  expanded?: boolean;
  controls?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls={controls}
      className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-brand/25 bg-brand-tint text-xs font-bold text-brand transition hover:border-brand/40 hover:bg-brand-soft focus:ring-4 focus:ring-brand/10"
    >
      ?
    </button>
  );
}

function CellOracleHelpModal({
  topic,
  isClosing,
  onClose,
}: {
  topic: CellOracleHelpTopic | null;
  isClosing: boolean;
  onClose: () => void;
}) {
  if (!topic) return null;

  const isBaseGrn = topic === "base-grn";
  const title = isBaseGrn
    ? "Custom base GRN CSV format"
    : "Cluster labels CSV format";
  const eyebrow = isBaseGrn ? "CellOracle base GRN" : "CellOracle grouping";

  return (
    <div
      className={`fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/45 px-4 py-6 ${
        isClosing ? "animate-modal-overlay-out" : "animate-modal-overlay"
      }`}
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={modalDialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[76vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl shadow-slate-900/20 ${
          isClosing ? "animate-modal-panel-out" : "animate-modal-panel"
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-brand">
            {eyebrow}
          </p>
          <h3 className="mt-2 text-xl font-bold text-slate-950">{title}</h3>
        </div>

        {isBaseGrn ? (
          <div className="mt-5 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-950">What this file means</h4>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                A custom base GRN is a TF-target prior. Each row says that a transcription factor is allowed to regulate a target gene before CellOracle fits the network from expression data.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-950">Example CSV</h4>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Use one row per candidate edge. Recommended columns are source and target.
              </p>
              <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs leading-6 text-slate-700">{`source,target
GATA1,KLF1
TAL1,MYB
SPI1,CEBPA`}</pre>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-950">What this file means</h4>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Cluster labels split cells into groups so CellOracle can infer cluster-specific networks. Leave this empty to run one global CellOracle network.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-950">Example CSV</h4>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Use one row per cell. Cell IDs must match the expression matrix columns, and every expression-matrix cell should appear exactly once.
              </p>
              <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs leading-6 text-slate-700">{`cell_id,cluster
AAACCTGAGACT,erythroid
AAACCTGCATGA,myeloid
AAACGGGTCCTA,erythroid`}</pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PreprocessingToggle({
  label,
  enabled,
  onToggle,
  compact = false,
}: {
  label: string;
  enabled: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      className="flex cursor-pointer items-center gap-3 text-left"
    >
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border transition ${
          enabled
            ? "border-brand bg-brand"
            : "border-slate-300 bg-white"
        }`}
      >
        {enabled && (
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="h-3.5 w-3.5"
          >
            <path
              d="M3.4 8.1 6.5 11.2 12.8 4.8"
              fill="none"
              stroke="white"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      <span
        className={
          compact
            ? "text-xs font-semibold text-slate-700"
            : "text-sm font-bold text-slate-950"
        }
      >
        {label}
      </span>
    </button>
  );
}
