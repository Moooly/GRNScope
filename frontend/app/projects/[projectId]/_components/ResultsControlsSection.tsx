import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AlgorithmCatalogItem } from "../_lib/types";
import ResultsEdgeCount from "./ResultsEdgeCount";
import { useNetworkViewCounts } from "./networkViewCounts";

function ThresholdInput({ value, min = 0, max, onCommit, label, disabled }: {
  value: number; min?: number; max: number; onCommit: (value: number) => void; label: string; disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = (text: string) => {
    clearTimeout(timer.current);
    setDraft(null);
    if (!text) return;
    const next = Math.max(min, Math.min(max, Number(text)));
    if (next !== value) onCommit(next);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <input type="text" inputMode="numeric" pattern="[0-9]*" aria-label={label} disabled={disabled}
    className="h-full min-w-0 border-x border-slate-200 bg-white px-0 text-center text-sm font-bold tabular-nums text-slate-900 outline-none disabled:opacity-50"
    value={draft ?? value}
    onChange={event => {
      const text = event.target.value;
      if (!/^\d*$/.test(text)) return;
      clearTimeout(timer.current);
      setDraft(text);
      if (text) timer.current = setTimeout(() => commit(text), 350);
    }}
    onBlur={() => { if (draft !== null) commit(draft); }}
    onKeyDown={event => {
      if (event.key === "Enter" && draft !== null) { event.preventDefault(); commit(draft); }
      if (event.key === "Escape") { clearTimeout(timer.current); setDraft(null); }
    }}
  />;
}

type ResultsControlsSectionProps = {
  completedAlgorithmIds: string[];
  algorithmCatalog?: AlgorithmCatalogItem[];
  selectedAlgorithmIds: string[];
  onChangeSelectedAlgorithmIds: (value: string[]) => void;
  resultScopes?: Array<{
    id: string;
    label: string;
    type: string;
    cellCount?: number;
    skipped?: boolean;
  }>;
  selectedResultScopeId?: string;
  onChangeSelectedResultScopeId?: (value: string) => void;
  evidenceThreshold: number;
  onChangeEvidenceThreshold: (value: number) => void;
  confidenceThreshold: number;
  onChangeConfidenceThreshold: (value: number) => void;
  confidenceRecoveryTopFraction?: number;
  onApplyConfidenceRecoveryTopFraction?: (value: number) => Promise<void> | void;
  isApplyingConfidenceRecoveryTopFraction?: boolean;
  confidenceRecoveryUpdateError?: string;
  directionConfidenceThreshold: number;
  onChangeDirectionConfidenceThreshold: (value: number) => void;
  signConfidenceThreshold: number;
  onChangeSignConfidenceThreshold: (value: number) => void;
  consensusThreshold: number;
  maxConsensusThreshold: number;
  onChangeConsensusThreshold: (value: number) => void;
  isConsensusView: boolean;
  compact?: boolean;
  methodsOnly?: boolean;
  projectId?: string;
  isGuideOpen?: boolean;
  onOpenGuide?: () => void;
};

type SettingsPanel = "algorithms" | "confidence";
type AlgorithmDirectionFilter = "all" | "directed" | "undirected";
type AlgorithmSignFilter = "all" | "signed" | "unsigned";

function ResultsControlsSection({
  completedAlgorithmIds,
  algorithmCatalog = [],
  selectedAlgorithmIds,
  onChangeSelectedAlgorithmIds,
  resultScopes = [],
  selectedResultScopeId = "global",
  onChangeSelectedResultScopeId,
  evidenceThreshold = 0.8,
  onChangeEvidenceThreshold = () => {},
  confidenceThreshold = 0.8,
  onChangeConfidenceThreshold = () => {},
  confidenceRecoveryTopFraction = 0.2,
  onApplyConfidenceRecoveryTopFraction,
  isApplyingConfidenceRecoveryTopFraction = false,
  confidenceRecoveryUpdateError = "",
  directionConfidenceThreshold = 0,
  onChangeDirectionConfidenceThreshold = () => {},
  signConfidenceThreshold = 0,
  onChangeSignConfidenceThreshold = () => {},
  consensusThreshold,
  onChangeConsensusThreshold,
  isConsensusView,
  compact = false,
  methodsOnly = false,
  onOpenGuide,
}: ResultsControlsSectionProps) {
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);
  // Published by the network section through context; null on pages that
  // render these controls without a network to count.
  const viewCounts = useNetworkViewCounts();
  const [openPanel, setOpenPanel] = useState<SettingsPanel | null>(null);
  const [recoveryRankDraft, setRecoveryRankDraft] = useState<string | null>(null);
  const [algorithmDirectionFilter, setAlgorithmDirectionFilter] =
    useState<AlgorithmDirectionFilter>("all");
  const [algorithmSignFilter, setAlgorithmSignFilter] =
    useState<AlgorithmSignFilter>("all");
  const [algorithmCategoryFilter, setAlgorithmCategoryFilter] = useState("all");
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSettingsMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!settingsMenuRef.current?.contains(event.target as Node)) {
        setIsSettingsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsSettingsMenuOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSettingsMenuOpen]);

  const effectiveMaxConsensusThreshold = Math.max(selectedAlgorithmIds.length, 1);
  const safeEvidenceThreshold = Number.isFinite(evidenceThreshold) ? evidenceThreshold : 0.8;
  const safeConfidenceThreshold = Number.isFinite(confidenceThreshold) ? confidenceThreshold : 0.8;
  const safeConfidenceRecoveryTopFraction = Number.isFinite(confidenceRecoveryTopFraction)
    ? Math.min(1, Math.max(0, confidenceRecoveryTopFraction))
    : 0.2;
  const safeDirectionThreshold = Number.isFinite(directionConfidenceThreshold)
    ? directionConfidenceThreshold
    : 0;
  const safeSignThreshold = Number.isFinite(signConfidenceThreshold)
    ? signConfidenceThreshold
    : 0;
  // Compared groups are chosen beside the result tabs instead.
  const selectableResultScopes = resultScopes.some((scope) => scope.type === "group")
    ? []
    : resultScopes.filter((scope) => !scope.skipped);
  const safeConsensusThreshold = Math.max(
    1,
    Math.min(consensusThreshold, effectiveMaxConsensusThreshold)
  );

  const toggleAlgorithm = (algorithmId: string) => {
    const isSelected = selectedAlgorithmIds.includes(algorithmId);
    if (isSelected) {
      if (selectedAlgorithmIds.length === 1) return;
      onChangeSelectedAlgorithmIds(selectedAlgorithmIds.filter((id) => id !== algorithmId));
      return;
    }
    onChangeSelectedAlgorithmIds([...selectedAlgorithmIds, algorithmId]);
  };

  const algorithmMetaMap = useMemo(
    () => new Map(algorithmCatalog.map((algorithm) => [algorithm.id, algorithm])),
    [algorithmCatalog]
  );

  const completedAlgorithmCategories = useMemo(() => {
    const categories = new Set<string>();

    completedAlgorithmIds.forEach((algorithmId) => {
      const category = algorithmMetaMap.get(algorithmId)?.category?.trim();
      if (category) categories.add(category);
    });

    return [...categories].sort((a, b) => a.localeCompare(b));
  }, [algorithmMetaMap, completedAlgorithmIds]);

  const filteredAlgorithmIds = useMemo(() => {
    return completedAlgorithmIds.filter((algorithmId) => {
      const meta = algorithmMetaMap.get(algorithmId);
      const isDirected = meta?.directed ?? true;
      const isSigned = meta?.signed ?? false;
      const category = meta?.category ?? "";

      if (algorithmDirectionFilter === "directed" && !isDirected) return false;
      if (algorithmDirectionFilter === "undirected" && isDirected) return false;
      if (algorithmSignFilter === "signed" && !isSigned) return false;
      if (algorithmSignFilter === "unsigned" && isSigned) return false;
      if (algorithmCategoryFilter !== "all" && category !== algorithmCategoryFilter) {
        return false;
      }

      return true;
    });
  }, [
    algorithmCategoryFilter,
    algorithmDirectionFilter,
    algorithmMetaMap,
    algorithmSignFilter,
    completedAlgorithmIds,
  ]);

  const hasAlgorithmFilter =
    algorithmDirectionFilter !== "all" ||
    algorithmSignFilter !== "all" ||
    algorithmCategoryFilter !== "all";

  const resetAlgorithmFilters = () => {
    setAlgorithmDirectionFilter("all");
    setAlgorithmSignFilter("all");
    setAlgorithmCategoryFilter("all");
  };

  const clampPercent = (value: number) => Math.min(1, Math.max(0, value));

  const updatePercent = (value: number, onChange: (value: number) => void) => {
    if (!Number.isFinite(value)) return;
    onChange(clampPercent(value / 100));
  };

  const adjustPercent = (
    currentValue: number,
    delta: number,
    onChange: (value: number) => void
  ) => {
    onChange(clampPercent(currentValue + delta / 100));
  };

  const adjustSupportingMethods = (delta: number) => {
    const nextValue = Math.min(
      effectiveMaxConsensusThreshold,
      Math.max(1, safeConsensusThreshold + delta)
    );
    onChangeConsensusThreshold(nextValue);
  };

  const panelHeader = (
    panel: SettingsPanel,
    title: string,
    subtitle?: ReactNode
  ) => {
    const isOpen = openPanel === panel;

    return (
      <button
        type="button"
        onClick={() => setOpenPanel((currentPanel) => (currentPanel === panel ? null : panel))}
        className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition ${
          isOpen
            ? "network-settings-primary-action border-brand bg-brand text-white"
            : "border-slate-200 bg-slate-100 text-slate-800 hover:border-brand/30 hover:bg-brand-soft"
        }`}
      >
        <span className="min-w-0 truncate text-sm font-bold">{title}</span>
        {subtitle && (
          <span
            className={`ml-auto shrink-0 truncate text-xs font-bold ${
              isOpen ? "text-white/90" : "text-brand"
            }`}
          >
            {subtitle}
          </span>
        )}
        <span className="shrink-0 text-xs font-bold">{isOpen ? "▴" : "▾"}</span>
      </button>
    );
  };

  const inlinePercentControl = (
    value: number,
    onChange: (value: number) => void,
    label: string
  ) => (
    <div
      className="grid h-9 w-[146px] shrink-0 grid-cols-[32px_52px_30px_32px] overflow-hidden rounded-lg border border-slate-200 bg-white"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => adjustPercent(value, -5, onChange)}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand"
        aria-label={`Decrease ${label}`}
      >
        -
      </button>
      <ThresholdInput value={Math.round(value * 100)} max={100} onCommit={n => updatePercent(n, onChange)} label={label} />
      <span className="flex h-full items-center justify-center border-r border-slate-200 text-xs font-bold text-slate-500">
        %
      </span>
      <button
        type="button"
        onClick={() => adjustPercent(value, 5, onChange)}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand"
        aria-label={`Increase ${label}`}
      >
        +
      </button>
    </div>
  );

  const inlineMethodsControl = () => (
    <div
      className="grid h-9 w-[146px] shrink-0 grid-cols-[32px_82px_32px] overflow-hidden rounded-lg border border-slate-200 bg-white"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => adjustSupportingMethods(-1)}
        disabled={!isConsensusView || safeConsensusThreshold <= 1}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
        aria-label="Decrease supporting methods"
      >
        -
      </button>
      <ThresholdInput value={safeConsensusThreshold} min={1} max={effectiveMaxConsensusThreshold}
        disabled={!isConsensusView} onCommit={onChangeConsensusThreshold} label="Minimum supporting methods" />
      <button
        type="button"
        onClick={() => adjustSupportingMethods(1)}
        disabled={!isConsensusView || safeConsensusThreshold >= effectiveMaxConsensusThreshold}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
        aria-label="Increase supporting methods"
      >
        +
      </button>
    </div>
  );

  const resultScopeControl = () => (
    <label
      className="relative block h-9 w-[146px] shrink-0"
      onClick={(event) => event.stopPropagation()}
    >
      <span className="sr-only">Result cluster</span>
      <select
        value={selectedResultScopeId}
        onChange={(event) => onChangeSelectedResultScopeId?.(event.target.value)}
        className="h-full w-full appearance-none rounded-lg border border-slate-200 bg-white py-0 pl-2 pr-7 text-center text-sm font-bold text-slate-900 outline-none transition hover:bg-slate-50 hover:text-brand focus:border-brand/40 focus:ring-4 focus:ring-brand/10"
        style={{ textAlignLast: "center" }}
        aria-label="Result cluster"
      >
        {selectableResultScopes.map((scope) => (
          <option key={scope.id} value={scope.id}>
            {scope.type === "global"
              ? "Global"
              : `${scope.label}${scope.cellCount ? ` (${scope.cellCount})` : ""}`}
          </option>
        ))}
      </select>
      <span
        className="pointer-events-none absolute right-2.5 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center text-xs font-bold leading-none text-slate-500"
        aria-hidden="true"
      >
        ▾
      </span>
    </label>
  );

  const inlineRow = (
    title: string,
    control: ReactNode,
    subtitle?: string
  ) => (
    <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-left text-slate-800">
      <span className="flex min-w-0 items-center">
        <span className="min-w-0">
          <span className="block text-sm font-bold leading-tight">{title}</span>
          {subtitle && (
            <span className="mt-0.5 block truncate text-xs font-semibold text-slate-500">
              {subtitle}
            </span>
          )}
        </span>
      </span>
      {control}
    </div>
  );

  const sectionLabel = (title: string, accessory?: ReactNode) => (
    <div className="flex items-center justify-between gap-2 px-1 pb-0.5 pt-1">
      <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
        {title}
      </span>
      {accessory}
    </div>
  );

  const compactSelect = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: Array<{ value: string; label: string }>
  ) => (
    <label className="relative min-w-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full appearance-none rounded-xl border-2 border-slate-200 bg-white px-3.5 pr-9 text-dense font-bold text-slate-700 outline-none transition hover:border-brand/30 hover:bg-brand-tint focus:border-brand/40 focus:ring-4 focus:ring-brand/10"
        aria-label={label}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span
        className="pointer-events-none absolute right-3.5 top-1/2 h-2 w-2 -translate-y-[65%] rotate-45 border-b-2 border-r-2 border-slate-500"
        aria-hidden="true"
      />
    </label>
  );

  const clampRecoveryRankPercent = (value: number) =>
    Math.min(99, Math.max(1, Math.round(value)));
  const recoveryRankPercent = Math.round(safeConfidenceRecoveryTopFraction * 100);
  const recoveryRankInputValue = recoveryRankDraft ?? String(recoveryRankPercent);
  const requestedRecoveryRankPercent = clampRecoveryRankPercent(
    Number(recoveryRankDraft ?? recoveryRankPercent)
  );
  const hasRecoveryRankChange =
    recoveryRankDraft !== null && requestedRecoveryRankPercent !== recoveryRankPercent;
  const adjustRecoveryRank = (delta: number) => {
    setRecoveryRankDraft(
      String(clampRecoveryRankPercent(Number(recoveryRankInputValue || recoveryRankPercent) + delta))
    );
  };
  const applyRecoveryRank = async () => {
    if (!hasRecoveryRankChange || !onApplyConfidenceRecoveryTopFraction) return;
    await onApplyConfidenceRecoveryTopFraction(requestedRecoveryRankPercent / 100);
    setRecoveryRankDraft(null);
  };
  const recoveryRankControl = (
    <div className="grid h-9 w-[146px] shrink-0 grid-cols-[32px_52px_30px_32px] overflow-hidden rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => adjustRecoveryRank(-5)}
        disabled={isApplyingConfidenceRecoveryTopFraction || requestedRecoveryRankPercent <= 1}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
        aria-label="Decrease recovery rank"
      >
        -
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={recoveryRankInputValue}
        onChange={(event) => setRecoveryRankDraft(event.target.value.replace(/[^0-9]/g, ""))}
        onBlur={() => {
          setRecoveryRankDraft(String(clampRecoveryRankPercent(Number(recoveryRankInputValue))));
        }}
        className="h-full min-w-0 border-x border-slate-200 bg-white px-0 text-center text-sm font-bold tabular-nums text-slate-900 outline-none"
        aria-label="Top percentage of candidates for recovery"
        disabled={isApplyingConfidenceRecoveryTopFraction}
      />
      <span className="flex h-full items-center justify-center border-r border-slate-200 text-xs font-bold text-slate-500">
        %
      </span>
      <button
        type="button"
        onClick={() => adjustRecoveryRank(5)}
        disabled={isApplyingConfidenceRecoveryTopFraction || requestedRecoveryRankPercent >= 99}
        className="h-full text-sm font-bold text-slate-500 transition hover:bg-slate-50 hover:text-brand disabled:cursor-not-allowed disabled:opacity-35"
        aria-label="Increase recovery rank"
      >
        +
      </button>
    </div>
  );

  const confidencePanel = (
    <>
      {panelHeader(
        "confidence",
        "Confidence",
        <>
          <span>≥ {Math.round(safeConfidenceThreshold * 100)}%</span>
          <span
            className="mx-2 inline-block h-3 w-px align-middle bg-current opacity-30 max-sm:hidden"
            aria-hidden="true"
          />
          <span className="max-sm:hidden">Top {recoveryRankPercent}% recovery</span>
        </>
      )}
      {openPanel === "confidence" && (
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2">
              <div className="min-w-0">
                <span className="block text-sm font-bold text-slate-800">Confidence level</span>
              </div>
              {inlinePercentControl(
                safeConfidenceThreshold,
                onChangeConfidenceThreshold,
                "Confidence level"
              )}
            </div>
            <div className="rounded-lg bg-slate-100 px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-slate-800">Recovery rank</span>
                </div>
                {recoveryRankControl}
              </div>
              {confidenceRecoveryUpdateError && (
                <p className="mt-2 text-xs font-semibold leading-4 text-red-600">
                  {confidenceRecoveryUpdateError}
                </p>
              )}
            </div>
          </div>
          <p className="mt-3 border-t border-slate-200 px-1 pt-3 text-xs font-medium leading-4 text-slate-500">
            Confidence is the share of runs in which an edge ranks in the top {requestedRecoveryRankPercent}% for its target. Changing recovery rank recalculates confidence.
          </p>
          {(hasRecoveryRankChange || isApplyingConfidenceRecoveryTopFraction) && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={applyRecoveryRank}
                disabled={!hasRecoveryRankChange || isApplyingConfidenceRecoveryTopFraction}
                className="network-settings-primary-action rounded-full bg-brand px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isApplyingConfidenceRecoveryTopFraction
                  ? "Recalculating…"
                  : "Recalculate confidence"}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (selectedAlgorithmIds.length > 0) {
      parts.push(
        selectedAlgorithmIds.length === 1
          ? (algorithmMetaMap.get(selectedAlgorithmIds[0])?.name ?? selectedAlgorithmIds[0])
          : `${selectedAlgorithmIds.length} methods`,
      );
    }
    if (!methodsOnly && safeEvidenceThreshold > 0) {
      parts.push(`Evidence ≥ ${Math.round(safeEvidenceThreshold * 100)}%`);
    }
    if (!methodsOnly && safeConfidenceThreshold > 0) {
      parts.push(`Confidence ≥ ${Math.round(safeConfidenceThreshold * 100)}%`);
    }
    return parts.join(" · ");
  }, [algorithmMetaMap, methodsOnly, safeConfidenceThreshold, safeEvidenceThreshold, selectedAlgorithmIds]);

  return (
    <div
      ref={settingsMenuRef}
      className={
        compact
          ? "relative shrink-0 text-slate-900 max-sm:static"
          : "relative rounded-2xl border border-slate-200 bg-white p-4 text-slate-900"
      }
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsSettingsMenuOpen((current) => !current)}
          aria-expanded={isSettingsMenuOpen}
          title={methodsOnly ? "Select methods and scope" : activeFilterSummary ? `Active network filters: ${activeFilterSummary}` : "Filters"}
          className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-dense max-sm:h-11 font-bold transition ${
            isSettingsMenuOpen
              ? "border-brand/40 bg-brand-soft text-brand"
              : "border-slate-200 bg-white text-slate-700 hover:border-brand/30 hover:bg-brand-soft/60 hover:text-brand"
          }`}
        >
          <span
            className="inline-flex w-4 items-center justify-center text-base leading-none text-brand"
            aria-hidden="true"
          >
            <svg viewBox="0 0 18 18" className="h-4 w-4" fill="none">
              <path d="M2.5 5h13M4.75 9h8.5M7 13h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </span>
          <span>{methodsOnly ? "Methods" : "Filters"}</span>
          {activeFilterSummary ? (
            <span className="hidden max-w-[20rem] truncate border-l border-slate-200 pl-2 text-xs font-medium tabular-nums text-slate-500 xl:inline">
              {activeFilterSummary}
            </span>
          ) : null}
          <span
            className={`text-xs leading-none max-sm:hidden ${
              isSettingsMenuOpen ? "text-brand" : "text-slate-500"
            }`}
          >
            {isSettingsMenuOpen ? "▴" : "▾"}
          </span>
        </button>
      </div>

      {isSettingsMenuOpen && (
        <div className={`${compact ? "network-settings-menu " : ""}absolute right-0 top-[calc(100%+10px)] z-[70] w-[min(460px,calc(100vw-3rem))] max-sm:inset-x-2 max-sm:top-[calc(100%+6px)] max-sm:w-auto max-h-[calc(100vh-var(--grnscope-header-height)-5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_24px_64px_-28px_rgba(15,23,42,0.42)] sm:p-5`}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-brand">
              Results settings
            </h2>
            <button
              type="button"
              onClick={onOpenGuide}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand/20 bg-brand-tint text-xs font-bold text-brand transition hover:border-brand/35 hover:bg-brand-soft"
              aria-label="Open results controls guide"
              title="Open results controls guide"
            >
              ?
            </button>
          </div>

          {viewCounts && <ResultsEdgeCount {...viewCounts} />}

          <div className="space-y-1.5">
            {!methodsOnly && sectionLabel("Filters")}
            {!methodsOnly && panelHeader("algorithms", "Algorithms")}
            {(methodsOnly || openPanel === "algorithms") && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                <div className="relative mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {compactSelect(
                    "Direction filter",
                    algorithmDirectionFilter,
                    (value) => setAlgorithmDirectionFilter(value as AlgorithmDirectionFilter),
                    [
                      { value: "all", label: "All directions" },
                      { value: "directed", label: "Directed" },
                      { value: "undirected", label: "Undirected" },
                    ]
                  )}
                  {compactSelect(
                    "Sign filter",
                    algorithmSignFilter,
                    (value) => setAlgorithmSignFilter(value as AlgorithmSignFilter),
                    [
                      { value: "all", label: "All signs" },
                      { value: "signed", label: "Signed" },
                      { value: "unsigned", label: "Unsigned" },
                    ]
                  )}
                  {compactSelect(
                    "Category filter",
                    algorithmCategoryFilter,
                    setAlgorithmCategoryFilter,
                    [
                      { value: "all", label: "All categories" },
                      ...completedAlgorithmCategories.map((category) => ({
                        value: category,
                        label: category,
                      })),
                    ]
                  )}
                  {hasAlgorithmFilter && (
                    <button
                      type="button"
                      onClick={resetAlgorithmFilters}
                      className="absolute right-0 top-[calc(100%+6px)] z-10 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-500 shadow-sm transition hover:border-brand/20 hover:bg-brand-tint hover:text-brand"
                    >
                      Reset
                    </button>
                  )}
                </div>
                {filteredAlgorithmIds.length > 0 ? (
                  <div className="grid max-h-[170px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                    {filteredAlgorithmIds.map((algorithmId) => {
                      const checked = selectedAlgorithmIds.includes(algorithmId);
                      const algorithmName =
                        algorithmMetaMap.get(algorithmId)?.name ?? algorithmId;

                      return (
                        <label
                          key={algorithmId}
                          className={`flex min-h-[46px] min-w-0 cursor-pointer items-center justify-center rounded-xl border-2 px-2 text-center text-dense font-bold transition ${
                            checked
                              ? "border-brand-line bg-brand-tint text-brand"
                              : "border-slate-200 bg-white text-slate-600 hover:border-brand-line hover:bg-brand-tint hover:text-brand"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleAlgorithm(algorithmId)}
                            className="sr-only"
                          />
                          <span className="block min-w-0 truncate">{algorithmName}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-xs font-bold text-slate-500">
                    No completed algorithms match these filters.
                  </div>
                )}
              </div>
            )}

            {!methodsOnly && confidencePanel}
            {selectableResultScopes.length > 1 &&
              inlineRow("Result cluster", resultScopeControl())}
            {!methodsOnly && <>
              {inlineRow(
                "Evidence",
                inlinePercentControl(
                  safeEvidenceThreshold,
                  onChangeEvidenceThreshold,
                  "Evidence"
                )
              )}
              {inlineRow(
                "Direction confidence",
                inlinePercentControl(
                  safeDirectionThreshold,
                  onChangeDirectionConfidenceThreshold,
                  "Direction confidence"
                )
              )}
              {inlineRow(
                "Sign confidence",
                inlinePercentControl(
                  safeSignThreshold,
                  onChangeSignConfidenceThreshold,
                  "Sign confidence"
                )
              )}
              {inlineRow("Minimum supporting methods", inlineMethodsControl())}
              </>}
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(ResultsControlsSection);
