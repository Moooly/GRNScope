"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Core } from "cytoscape";
import NetworkGraph, {
  MIN_NETWORK_ZOOM,
  MAX_NETWORK_ZOOM,
} from "./NetworkGraph";
import { DownloadIcon } from "./DownloadMenu";
import CircosNetworkGraph from "./CircosNetworkGraph";
import { CircosKey } from "./CircosLegend";
import CircosOverview, { circosFocusLabel } from "./CircosOverview";
import { buildCircosSummary, circosScope, type CircosFocus } from "./circosModel";
import NetworkHelpModal from "./NetworkHelpModal";
import {
  NETWORK_APPEARANCES,
  resolveNetworkAppearance,
  type NetworkAppearance,
} from "./networkAppearance";
import NetworkLegend from "./NetworkLegend";
import { openingEdgeBudget, selectOpeningEdges } from "./networkOpeningView";
import NetworkCanvas, { fitNetwork } from "./network/NetworkCanvas";
import { NetworkLinkFilter } from "./network/Legend";
import { DEFAULT_PALETTE, PALETTES, type PaletteName } from "./network/theme";
import { figureCounts, passesEffect, type EdgeWidthBy, type EffectFilter, type NodeSizeBy } from "./network/encoding";
import { nodeDegrees } from "./network/model";
import { NetworkViewCountsProvider, type NetworkViewCounts } from "./networkViewCounts";
import NetworkInspectorPanel from "./network/Inspector";
import NetworkTablePanel from "./network/TablePanel";
import NetworkInspector from "./NetworkInspector";
import {
  edgeMetric,
  hasDirection,
  type NetworkMetric,
} from "./networkVisualEncoding";
import type { AggregatedEdge, NodeInfo, GenomeReference } from "../_lib/types";
import type { NetworkFigureContext } from "./networkFigureExport";
import { paperFileBase, type PaperContext } from "./network/paperData";
import "./networkWorkspace.css";

type Layout = "force" | "hierarchical" | "concentric" | "circular" | "circos";
type Props = {
  networkLayout: Layout;
  setNetworkLayout: (layout: Layout) => void;
  onExportNetwork: (
    format: "png" | "svg",
    context: NetworkFigureContext,
  ) => void | Promise<void>;
  onExportCircosPng: (svg: SVGSVGElement) => void | Promise<void>;
  onGraphReady?: (cy: Core | null) => void;
  networkNodes: NodeInfo[];
  genomeReference: GenomeReference | null;
  filteredNetworkEdges: AggregatedEdge[];
  selectedGene: string | null;
  selectedEdgeKey: string | null;
  setSelectedGene: (id: string | null) => void;
  setSelectedEdgeKey: (id: string | null) => void;
  selectedNode: NodeInfo | null;
  isolatedGene: string | null;
  setIsolatedGene: (id: string | null) => void;
  cellOracleReady: boolean;
  perturbationGenes: string[];
  onOpenPerturbation: (gene: string) => void;
  resultsControls?: ReactNode;
  selectedAlgorithmIds: string[];
  scopeLabel: string;
  filterChips?: ReactNode;
  filterSummary: string;
  projectName?: string;
  projectId?: string;
};

const layoutOptions = [
  {
    value: "force",
    label: "Force",
    title: "Explore hubs, branches and connections",
  },
  {
    value: "hierarchical",
    label: "Hierarchical",
    title: "Arrange regulation in directional layers",
  },
  {
    value: "concentric",
    label: "Hubs",
    title: "Place high-degree regulators near the center",
  },
  {
    value: "circular",
    label: "Circular",
    title: "Arrange nodes around a circle",
  },
  {
    value: "circos",
    label: "Circos",
    title: "Explore regulatory flow between chromosomes",
  },
] as const;

const NETWORK_ZOOM_FACTOR = 1.2;

export default function NetworkVisualizationSection(props: Props) {
  const {
    networkLayout,
    setNetworkLayout,
    networkNodes,
    genomeReference,
    filteredNetworkEdges,
    selectedGene,
    selectedEdgeKey,
    selectedNode,
    isolatedGene,
    setIsolatedGene,
    selectedAlgorithmIds,
    scopeLabel,
    resultsControls,
  } = props;
  // Focused consensus is the default: it shows sign, method agreement,
  // evidence and connectivity at once, and NetworkGraph hands networks larger
  // than BRAID_MAX_NODES to the atlas automatically. `?style=` still overrides
  // it for evaluating the older styles without adding chrome to the toolbar.
  const [appearance, setAppearance] = useState<NetworkAppearance>("braid");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const requested = new URLSearchParams(window.location.search).get("style");
    if (requested && requested in NETWORK_APPEARANCES) {
      setAppearance(requested as NetworkAppearance);
    }
  }, []);
  // Resolve exactly as the canvas does, so the legend never describes a view
  // the user is not looking at.
  const activeAppearance =
    networkLayout === "circos"
      ? "classic"
      : resolveNetworkAppearance(appearance, networkNodes.length);
  const palette = NETWORK_APPEARANCES[activeAppearance];
  const [metricChoice, setMetric] = useState<NetworkMetric | null>(null);
  const hasVerifiedConfidence = filteredNetworkEdges.some(
    (edge) =>
      edgeMetric(edge, "confidence", selectedAlgorithmIds.length) !== null,
  );
  const metric =
    metricChoice === "confidence" && !hasVerifiedConfidence
      ? "evidence"
      : (metricChoice ?? (hasVerifiedConfidence ? "confidence" : "evidence"));
  const [highlightedMethod, setHighlightedMethod] = useState<string | null>(
    null,
  );
  const [isExportConfirmOpen, setIsExportConfirmOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [networkZoom, setNetworkZoom] = useState(1);
  const [networkMinZoom, setNetworkMinZoom] = useState(MIN_NETWORK_ZOOM);
  const graphZoomHandlerRef = useRef<(() => void) | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const coreRef = useRef<Core | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const { onGraphReady } = props;
  const graphReady = useCallback(
    (graph: Core | null) => {
      const previousGraph = coreRef.current;
      const previousZoomHandler = graphZoomHandlerRef.current;

      if (previousGraph && previousZoomHandler && !previousGraph.destroyed()) {
        previousGraph.off("zoom", previousZoomHandler);
      }

      coreRef.current = graph;
      graphZoomHandlerRef.current = null;

      if (graph && !graph.destroyed()) {
        const handleZoom = () => {
          setNetworkZoom(graph.zoom());
          setNetworkMinZoom(graph.minZoom());
        };
        graphZoomHandlerRef.current = handleZoom;
        graph.on("zoom", handleZoom);
        setNetworkZoom(graph.zoom());
        setNetworkMinZoom(graph.minZoom());
      } else {
        setNetworkZoom(1);
        setNetworkMinZoom(MIN_NETWORK_ZOOM);
      }

      onGraphReady?.(graph);
    },
    [onGraphReady],
  );

  const changeNetworkZoom = useCallback((factor: number) => {
    const graph = coreRef.current;
    if (!graph || graph.destroyed()) return;

    // Use the graph's live floor, which is relaxed for tall layouts, rather than
    // the static constant -- otherwise the button stops short of what fit allows.
    const nextZoom = Math.min(
      MAX_NETWORK_ZOOM,
      Math.max(graph.minZoom(), graph.zoom() * factor),
    );

    graph.stop(true, false);
    graph.zoom({
      level: nextZoom,
      renderedPosition: {
        x: graph.width() / 2,
        y: graph.height() / 2,
      },
    });
  }, []);

  // Results Settings decides which relationships are credible; the opening
  // view also decides how many can be read at once. Neither cut is hidden: the
  // live count inside Results Settings reports what the filters produced, and
  // the canvas caption carries the trimmed total for readers who never open
  // the panel.
  // The complete network (every relationship passing Results Settings) is the
  // only view; the old trimmed "Overview" has been retired.
  const [showAllEdges, setShowAllEdges] = useState(true);
  const [sizeBy, setSizeBy] = useState<NodeSizeBy>("all");
  const [widthBy, setWidthBy] = useState<EdgeWidthBy>("evidence");
  const [effect, setEffect] = useState<EffectFilter>("all");
  const [isDisplayMenuOpen, setIsDisplayMenuOpen] = useState(false);
  const displayMenuRef = useRef<HTMLDivElement | null>(null);
  // Palette and spacing are fixed; node size and line width are chosen in Display.
  const figurePalette: PaletteName = DEFAULT_PALETTE;
  const legendPalette = PALETTES[figurePalette];
  // No control changes this any more (the reset-layout button was removed); kept so the canvas prop stays wired.
  const [layoutNonce] = useState(0);
  // Side-by-side table: open by default, resizable, can be hidden.
  const [tableOpen, setTableOpen] = useState(true);
  const [tableWidth, setTableWidth] = useState(420);
  const [circosFocus, setCircosFocus] = useState<CircosFocus | null>(null);
  const [hoveredEdgeKey, setHoveredEdgeKey] = useState<string | null>(null);
  const [highlightedEdgeKeys, setHighlightedEdgeKeys] = useState<string[] | null>(null);
  const splitRef = useRef<HTMLDivElement | null>(null);
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = splitRef.current?.getBoundingClientRect();
    if (!box) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => setTableWidth(Math.round(Math.max(340, Math.min(box.width * 0.6, box.right - e.clientX))));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // The rebuilt canvas is what the project page shows. The previous renderer
  // is still here, reachable with ?canvas=legacy, because the inspector,
  // Circos, figure export and the trajectory and perturbation views all reach
  // into it -- it comes out in one piece once nothing depends on it, not by
  // being deleted underneath them.
  const [useNewCanvas, setUseNewCanvas] = useState(true);
  useEffect(() => {
    if (typeof window === "undefined") return;
    setUseNewCanvas(
      new URLSearchParams(window.location.search).get("canvas") !== "legacy",
    );
  }, []);
  const opening = useMemo(
    () =>
      selectOpeningEdges(
        filteredNetworkEdges,
        networkNodes.length,
        showAllEdges || Boolean(isolatedGene),
      ),
    [filteredNetworkEdges, networkNodes.length, showAllEdges, isolatedGene],
  );
  const edges = opening.edges;
  // Rebuilt only when a number actually moves, so opening or closing the panel
  // cannot make the readout animate a change that did not happen.
  const viewCounts = useMemo<NetworkViewCounts>(
    () => ({
      shown: opening.shown,
      total: opening.total,
      trimmed: opening.trimmed,
      showAll: showAllEdges,
      canShowAll: opening.total > openingEdgeBudget(networkNodes.length),
      onToggleShowAll: () => setShowAllEdges((current) => !current),
    }),
    [opening.shown, opening.total, opening.trimmed, showAllEdges, networkNodes.length],
  );
  const nodes = useMemo(
    () => networkNodes.filter((node) =>
      edges.some((edge) => edge.source === node.id || edge.target === node.id),
    ),
    [edges, networkNodes],
  );
  const effectiveSizeBy: NodeSizeBy = edges.some((e) => hasDirection(e)) ? sizeBy : "all";
  const tableMode = useNewCanvas || networkLayout === "circos";
  const hasUnsignedLinks = edges.some((e) => e.sign === 0);
  const effectiveEffect: EffectFilter = effect === "unknown" && !hasUnsignedLinks ? "all" : effect;
  const visibleEdges = useMemo(() => edges.filter((e) => passesEffect(e.sign, effectiveEffect)), [edges, effectiveEffect]);
  const circosSummary = useMemo(() => networkLayout === "circos" && genomeReference
    ? buildCircosSummary(nodes, visibleEdges, genomeReference) : null,
  [networkLayout, genomeReference, nodes, visibleEdges]);
  const circosView = circosSummary ? circosScope(circosSummary, circosFocus) : null;
  const linkFilter = (variant: "line" | "chips" | "inline") => (
    <NetworkLinkFilter
      relationships={edges.length}
      signCounts={{
        activation: edges.filter((e) => e.sign === 1).length,
        repression: edges.filter((e) => e.sign === -1).length,
        unknown: edges.filter((e) => e.sign === 0).length,
      }}
      effect={effectiveEffect}
      onEffectChange={setEffect}
      palette={figurePalette}
      variant={variant}
    />
  );
  const figureKeyCounts = useMemo(() => {
    const degrees = nodeDegrees(edges)[effectiveSizeBy];
    const effectiveWidth: EdgeWidthBy = selectedAlgorithmIds.length > 1 ? widthBy : "evidence";
    return figureCounts(visibleEdges, effectiveWidth, selectedAlgorithmIds.length, nodes.map((node) => degrees.get(node.id) ?? 0));
  }, [edges, visibleEdges, nodes, effectiveSizeBy, widthBy, selectedAlgorithmIds.length]);
  const selectedEdge =
    edges.find((edge) => edge.key === selectedEdgeKey) ?? null;
  const selectedVisibleNode =
    selectedNode && nodes.some((n) => n.id === selectedNode.id)
      ? selectedNode
      : null;
  const effectiveHighlight =
    highlightedMethod && selectedAlgorithmIds.includes(highlightedMethod)
      ? highlightedMethod
      : null;
  const selectGene = (id: string | null) => {
    props.setSelectedGene(id);
    props.setSelectedEdgeKey(null);
  };
  const selectEdge = (id: string | null) => {
    props.setSelectedEdgeKey(id);
    props.setSelectedGene(null);
  };
  const focus = (id: string) => {
    setIsolatedGene(id);
    setNetworkLayout("force");
    selectGene(id);
  };
  const clearSelection = () => {
    props.setSelectedGene(null);
    props.setSelectedEdgeKey(null);
  };
  const selectCircosFocus = (next: CircosFocus | null) => {
    setCircosFocus(next);
    clearSelection();
    if (next) setTableOpen(true);
  };
  const closeExportConfirm = () => {
    setIsExportConfirmOpen(false);
  };

  // Download for a paper: the figure (183 mm, print units), the supplementary
  // workbook, the figure legend, or all of them in one ZIP.
  const [legendCopied, setLegendCopied] = useState(false);
  const paperContext = (): PaperContext => ({
    projectName: props.projectName ?? "network", projectId: props.projectId ?? "",
    methods: selectedAlgorithmIds, filters: props.filterSummary, scope: scopeLabel,
    focus: isolatedGene, effect: effectiveEffect, palette: figurePalette, sizeBy,
    widthBy: selectedAlgorithmIds.length > 1 ? widthBy : "evidence",
  });
  const downloadPaper = async (what: "pdf" | "svg" | "png" | "xlsx" | "csv" | "zip") => {
    const graph = coreRef.current;
    setExporting(true);
    setExportError("");
    try {
      if (!graph || graph.destroyed() || !graph.elements().length) throw new Error("There is no network to export.");
      if (graph.scratch("galaxyBusy")) throw new Error("The network is still arranging. Please wait a moment and try again.");
      const ctx = paperContext(), base = paperFileBase(ctx);
      const figures = await import("./network/paperExport");
      const data = await import("./network/paperData");
      if (what === "pdf") data.saveBlob(await figures.paperFigurePdf(graph), `${base}-figure.pdf`);
      else if (what === "svg") data.saveBlob(figures.paperFigureSvg(graph), `${base}-figure.svg`);
      else if (what === "png") data.saveBlob(await figures.paperFigurePng(graph), `${base}-figure.png`);
      else if (what === "xlsx") data.saveBlob(await data.supplementaryWorkbook(nodes, visibleEdges, ctx), `${base}-table.xlsx`);
      else if (what === "csv") data.saveBlob(new Blob([data.linksCsv(visibleEdges)], { type: "text/csv;charset=utf-8" }), `${base}-edges.csv`);
      else {
        const { default: JSZip } = await import("jszip");
        const zip = new JSZip();
        zip.file(`${base}-figure.pdf`, await figures.paperFigurePdf(graph));
        zip.file(`${base}-figure.svg`, figures.paperFigureSvg(graph));
        zip.file(`${base}-figure.png`, await figures.paperFigurePng(graph));
        zip.file(`${base}-table.xlsx`, await data.supplementaryWorkbook(nodes, visibleEdges, ctx));
        zip.file(`${base}-edges.csv`, data.linksCsv(visibleEdges));
        zip.file(`${base}-figure-legend.txt`, `${data.figureLegend(nodes, visibleEdges, ctx)}\n`);
        data.saveBlob(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), `${base}.zip`);
      }
      closeExportConfirm();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Could not export. Please try again.");
    } finally {
      setExporting(false);
    }
  };
  const copyLegend = async () => {
    const { figureLegend } = await import("./network/paperData");
    const text = figureLegend(nodes, visibleEdges, paperContext());
    try { await navigator.clipboard.writeText(text); }
    catch { setExportError("Could not copy to the clipboard. Please allow clipboard access and try again."); return; }
    setLegendCopied(true);
    setTimeout(() => setLegendCopied(false), 2400);
  };

  useEffect(() => {
    if (!isDisplayMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (displayMenuRef.current && !displayMenuRef.current.contains(event.target as Node)) {
        setIsDisplayMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsDisplayMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDisplayMenuOpen]);

  useEffect(() => {
    if (!isExportConfirmOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (exportMenuRef.current?.contains(target)) return;
      closeExportConfirm();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeExportConfirm();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isExportConfirmOpen]);

  const exportFigure = async (format: "png" | "svg") => {
    setExporting(true);
    setExportError("");
    try {
      if (networkLayout === "circos") {
        if (svgRef.current) await props.onExportCircosPng(svgRef.current);
      } else
        await props.onExportNetwork(format, {
          metric: useNewCanvas ? "evidence" : metric,
          // Resolved, not requested: an exported figure of a 100-gene network
          // is an atlas, and its legend has to say so.
          appearance: activeAppearance,
          methodCount: selectedAlgorithmIds.length,
          scope: scopeLabel,
          geneCount: nodes.length,
          edgeCount: edges.length,
          matchingEdges: filteredNetworkEdges.length,
          methods: selectedAlgorithmIds,
          filters: props.filterSummary,
          focus: isolatedGene,
          highlightedMethod: effectiveHighlight,
          selectionRule: isolatedGene ? "All matching direct relationships of the focused gene" : opening.trimmed ? `Overview: top ${opening.shown} by method support, then verified bootstrap confidence or evidence` : "All relationships passing the selected filters",
        });
    } catch (error) {
      setExportError(
        error instanceof Error
          ? error.message
          : "Could not export the network. Please try again.",
      );
    } finally {
      setExporting(false);
    }
  };
  return (
    <div>
      <section
        data-reveal="network"
        data-reveal-fade=""
        className="network-atlas grn-atlas"
        data-appearance={activeAppearance}
        style={
          {
            "--grn-network-bg": palette.background,
            "--grn-network-text": palette.text,
            "--grn-network-node": palette.node,
          } as import("react").CSSProperties
        }
        aria-label="Regulatory network workspace"
      >
        <header className="relative z-40 border-b border-slate-100 bg-white px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="grn-layout-picker inline-flex h-9 items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5"
                aria-label="Network layout"
              >
                {layoutOptions.map(({ value, label, title }) => {
                  const isActive = networkLayout === value;
                  const unavailable = value === "circos" && !genomeReference;

                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => { setCircosFocus(null); setNetworkLayout(value); }}
                      title={unavailable ? "Circos requires matching human (GRCh38) or mouse (GRCm39) coordinates." : title}
                      disabled={unavailable}
                      aria-pressed={isActive}
                      className={`h-full rounded-full px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        isActive
                          ? "bg-[#1b75a6] text-white shadow-sm"
                          : "text-slate-600 hover:bg-white hover:text-[#1b75a6]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowHelp(true);
                }}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[11px] font-extrabold leading-none text-slate-500 transition hover:border-[#1b75a6]/40 hover:bg-[#eef6fb] hover:text-[#1b75a6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1b75a6]/30"
                aria-label="Open network visual guide"
                aria-haspopup="dialog"
                aria-controls="network-visual-guide-title"
                title="How to read the network"
              >
                ?
              </button>

              {isolatedGene ? (
                <button
                  type="button"
                  onClick={() => setIsolatedGene(null)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#168f98]/25 bg-[#e9f7f7] px-3 text-[11.5px] font-bold text-[#116f76] transition hover:bg-[#dff2f2]"
                  title="Return to the full network"
                >
                  Focus: <span className="italic">{isolatedGene}</span>
                  <span aria-hidden="true">×</span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {resultsControls ? (
                <div className="network-atlas-controls shrink-0">
                  <NetworkViewCountsProvider value={viewCounts}>
                    {resultsControls}
                  </NetworkViewCountsProvider>
                </div>
              ) : null}

              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsDisplayMenuOpen(false);
                    setIsExportConfirmOpen((current) => !current);
                  }}
                  disabled={exporting || !edges.length || (networkLayout === "circos" && !genomeReference)}
                  aria-label="Export current network figure"
                  aria-expanded={isExportConfirmOpen}
                  aria-haspopup="dialog"
                  title="Export current network figure"
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-[13px] font-bold text-slate-700 transition hover:border-[#1b75a6]/30 hover:bg-[#eef6fb]/60 hover:text-[#1b75a6] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <DownloadIcon />
                  Export
                  <span
                    className={`text-[10px] text-slate-400 transition-transform ${isExportConfirmOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  >
                    ▾
                  </span>
                </button>
                {isExportConfirmOpen && useNewCanvas && networkLayout !== "circos" ? (
                  <div className="dl-menu" role="dialog" aria-modal="false" aria-label="Download">
                    <div className="dl-line"><span className="dl-t">Network</span><div className="dl-pills">
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("png")}>PNG</button>
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("svg")}>SVG</button>
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("pdf")}>PDF</button>
                    </div></div>
                    <div className="dl-line"><span className="dl-t">Data table</span><div className="dl-pills">
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("xlsx")}>Excel</button>
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("csv")}>CSV</button>
                    </div></div>
                    <div className="dl-line"><span className="dl-t">Caption</span><div className="dl-pills">
                      <button type="button" className={`dl-pill${legendCopied ? " is-done" : ""}`} onClick={() => void copyLegend()}>{legendCopied ? "✓ Copied" : "Copy"}</button>
                    </div></div>
                    <div className="dl-line"><span className="dl-t">Everything</span><div className="dl-pills">
                      <button type="button" className="dl-pill" disabled={exporting} onClick={() => void downloadPaper("zip")}>ZIP</button>
                    </div></div>
                    {exporting && <div className="dl-busy">Preparing…</div>}
                  </div>
                ) : isExportConfirmOpen ? (
                  <div
                    className="absolute right-0 top-[calc(100%+0.75rem)] z-40 w-[min(22rem,calc(100vw-3rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white/98 p-2 text-slate-900 shadow-2xl shadow-slate-900/15 backdrop-blur-xl"
                    role="dialog"
                    aria-modal="false"
                    aria-label="Download current network"
                  >
                    {networkLayout !== "circos" && (
                      <button
                        type="button"
                        onClick={() => {
                          void exportFigure("svg");
                          closeExportConfirm();
                        }}
                        className="group flex w-full items-center justify-between gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-[#f2f9fc]"
                      >
                        <span>
                          <span className="block text-sm font-bold text-slate-900">
                            Publication vector
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                            Complete displayed network with labels and a figure legend.
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#1b75a6]">
                          SVG
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void exportFigure("png");
                        closeExportConfirm();
                      }}
                      className="group flex w-full items-center justify-between gap-4 rounded-xl px-3 py-3 text-left transition hover:bg-[#f2f9fc]"
                    >
                      <span>
                        <span className="block text-sm font-bold text-slate-900">
                          Presentation image
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                          High-resolution figure with the same layout and legend.
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-[#1b75a6]">
                        PNG
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        {exportError && (
          <p className="grn-error" role="alert">
            {exportError}
          </p>
        )}
        {!tableMode ? (
        <NetworkLegend
          appearance={activeAppearance}
          metric={metric}
          methodCount={selectedAlgorithmIds.length}
          onChangeMetric={setMetric}
          confidenceDisabled={!hasVerifiedConfidence}
        />
        ) : null}
        <div
          ref={splitRef}
          className={tableMode
            ? `grn-stage grn-split${tableOpen ? " grn-split-open" : ""}${networkLayout === "circos" ? " grn-stage-circos" : ""}`
            : `grn-stage${selectedEdge || selectedVisibleNode ? " grn-stage-inspecting" : ""}`}
          style={tableMode ? { "--grn-table-width": `${tableWidth}px` } as CSSProperties : undefined}
        >
          <div className="grn-graph-region">
            {!nodes.length ? (
              <div className="grn-empty">
                <span>◎</span>
                <h3>No relationships in this view</h3>
                <p>
                  Choose a completed method or loosen the result filters to
                  explore its network.
                </p>
                {isolatedGene && (
                  <button onClick={() => setIsolatedGene(null)}>
                    Return to the atlas
                  </button>
                )}
              </div>
            ) : networkLayout === "circos" ? (genomeReference ? (
              <div className="grn-circos">
                <CircosNetworkGraph
                  genomeReference={genomeReference}
                  nodes={nodes}
                  edges={visibleEdges}
                  focus={circosView?.focus ?? null}
                  onFocusChange={selectCircosFocus}
                  selectedGene={selectedGene}
                  selectedEdgeKey={selectedEdgeKey}
                  onSelectGene={selectGene}
                  onSelectEdge={selectEdge}
                  svgRef={svgRef}
                />
              </div>
              ) : (
              <div className="grn-empty">
                <h3>Circos is unavailable for this reference</h3>
                <p>This layout supports human (GRCh38) and mouse (GRCm39) projects with matching gene coordinates.</p>
              </div>
              )
            ) : useNewCanvas ? (
              <NetworkCanvas
                nodes={nodes}
                edges={edges}
                selectedGene={selectedGene}
                selectedEdgeKey={selectedEdgeKey}
                layout={networkLayout}
                onSelectGene={selectGene}
                onSelectEdge={selectEdge}
                onGraphReady={graphReady}
                totalRelationships={opening.total}
                methodCount={selectedAlgorithmIds.length}
                sizeBy={sizeBy}
                widthBy={selectedAlgorithmIds.length > 1 ? widthBy : "evidence"}
                onSizeByChange={setSizeBy}
                onWidthByChange={setWidthBy}
                effect={effectiveEffect}
                spacing={100}
                layoutNonce={layoutNonce}
                palette={figurePalette}
                hoveredEdgeKey={hoveredEdgeKey}
                highlightedEdgeKeys={highlightedEdgeKeys}
              />
            ) : (
              <NetworkGraph
                nodes={nodes}
                edges={edges}
                layout={networkLayout}
                appearance={appearance}
                metric={metric}
                methodCount={selectedAlgorithmIds.length}
                highlightedMethod={effectiveHighlight}
                selectedGene={selectedVisibleNode?.id ?? null}
                selectedEdgeKey={selectedEdge?.key ?? null}
                onSelectGene={selectGene}
                onSelectEdge={selectEdge}
                onGraphReady={graphReady}
              />
            )}
            {networkLayout !== "circos" && nodes.length > 0 && (
              <div
                className="absolute bottom-3.5 left-3.5 z-20 inline-flex h-9 overflow-hidden rounded-full border border-slate-200/90 bg-white/92 shadow-sm backdrop-blur-sm"
                aria-label="Network zoom"
              >
                <button
                  type="button"
                  onClick={() => changeNetworkZoom(1 / NETWORK_ZOOM_FACTOR)}
                  disabled={networkZoom <= networkMinZoom + 0.001}
                  className="inline-flex h-full w-9 items-center justify-center border-r border-slate-200/80 text-sm font-bold text-slate-600 transition hover:bg-[#eef6fb] hover:text-[#1b75a6] disabled:cursor-default disabled:opacity-30"
                  aria-label="Zoom out network"
                  title="Zoom out"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => changeNetworkZoom(NETWORK_ZOOM_FACTOR)}
                  disabled={networkZoom >= MAX_NETWORK_ZOOM - 0.001}
                  className="inline-flex h-full w-9 items-center justify-center text-sm font-bold text-slate-600 transition hover:bg-[#eef6fb] hover:text-[#1b75a6] disabled:cursor-default disabled:opacity-30"
                  aria-label="Zoom in network"
                  title="Zoom in"
                >
                  +
                </button>
                {useNewCanvas && (
                  <button
                    type="button"
                    onClick={() => { const graph = coreRef.current; if (graph && !graph.destroyed()) fitNetwork(graph); }}
                    className="inline-flex h-full w-9 items-center justify-center border-l border-slate-200/80 text-slate-600 transition hover:bg-[#eef6fb] hover:text-[#1b75a6]"
                    aria-label="Fit network to view"
                    title="Fit view"
                  >
                    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>
                  </button>
                )}
              </div>
            )}
            {tableMode && nodes.length > 0 && networkLayout !== "circos" ? (
              <div
                className="grn-canvas-legend absolute bottom-3.5 right-3.5 z-20 flex max-w-[calc(100%-9.5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-[11.5px] text-slate-600 shadow-sm backdrop-blur-sm"
                aria-label="Network legend and edge filter"
              >
                <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill={legendPalette.tf} /></svg>
                    TF
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill={legendPalette.node} /></svg>
                    Gene
                  </span>
                  {edges.some((e) => !hasDirection(e)) ? (
                    <span className="inline-flex items-center gap-1.5" title="Dashed edges have unresolved direction">
                      <svg width="20" height="8" aria-hidden="true"><path d="M1 4H19" stroke={legendPalette.activates} strokeWidth="1.5" strokeDasharray="3.5 2.5" /></svg>
                      undirected
                    </span>
                  ) : null}
                  {figureKeyCounts?.hasConfidence ? (
                    <span className="hidden items-center gap-1.5 sm:inline-flex" title="Opacity reflects bootstrap recovery confidence">
                      <svg width="24" height="8" aria-hidden="true">
                        {[0.25, 0.55, 1].map((o, i) => (
                          <path key={i} d={`M${1 + i * 8} 4h6`} stroke={legendPalette.activates} strokeWidth="2" opacity={o} />
                        ))}
                      </svg>
                      confidence
                    </span>
                  ) : null}
                </span>
                <span className="hidden h-3.5 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
                <div className="inline-flex items-center">
                  {linkFilter("inline")}
                </div>
                <span className="hidden h-3.5 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
                <div ref={displayMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportConfirmOpen(false);
                      setIsDisplayMenuOpen((current) => !current);
                    }}
                    aria-expanded={isDisplayMenuOpen}
                    aria-haspopup="dialog"
                    aria-label="Node size and line width settings"
                    title="Node size and line width"
                    className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1b75a6]/30 ${
                      isDisplayMenuOpen
                        ? "bg-[#eef6fb] text-[#1b75a6]"
                        : "text-slate-600 hover:bg-slate-100 hover:text-[#1b75a6]"
                    }`}
                  >
                    <svg viewBox="0 0 18 18" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
                      <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      <circle cx="6.5" cy="5" r="1.75" fill="currentColor" />
                      <circle cx="11.5" cy="9" r="1.75" fill="currentColor" />
                      <circle cx="8" cy="13" r="1.75" fill="currentColor" />
                    </svg>
                    {(effectiveSizeBy !== "all" || (selectedAlgorithmIds.length > 1 && widthBy !== "evidence")) ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#1b75a6]" aria-hidden="true" />
                    ) : null}
                    <span
                      className={`text-[9px] text-slate-400 transition-transform ${isDisplayMenuOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    >
                      ▴
                    </span>
                  </button>
                  {isDisplayMenuOpen ? (
                    <div
                      role="dialog"
                      aria-modal="false"
                      aria-label="Network display settings"
                      className="absolute bottom-[calc(100%+0.6rem)] right-0 z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 text-slate-900 shadow-2xl shadow-slate-900/15"
                    >
                      <div>
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-slate-400">
                          Node size by
                        </p>
                        <div className="mt-2 space-y-1">
                          {(
                            [
                              { id: "all", label: "All edges", sub: "Total incoming + outgoing connections" },
                              { id: "out", label: "Targets", sub: "Genes regulated by this node" },
                              { id: "in", label: "Regulators", sub: "Genes regulating this node" },
                            ] as const
                          ).map((option) => {
                            const disabled = option.id !== "all" && !edges.some((e) => hasDirection(e));
                            const selected = effectiveSizeBy === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                disabled={disabled}
                                onClick={() => setSizeBy(option.id)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                  selected
                                    ? "bg-[#eef6fb] text-[#1b75a6]"
                                    : "text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block text-xs font-bold">{option.label}</span>
                                  <span className="block text-[11px] text-slate-500">{option.sub}</span>
                                </span>
                                {selected ? (
                                  <span className="text-xs font-bold text-[#1b75a6]" aria-hidden="true">✓</span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-3.5 border-t border-slate-100 pt-3">
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-slate-400">
                          Line width by
                        </p>
                        <div className="mt-2 space-y-1">
                          {(
                            [
                              { id: "evidence", label: "Evidence score", sub: "Per-target rank evidence (0–1)" },
                              { id: "support", label: "Methods agreeing", sub: "Count of selected methods reporting edge" },
                            ] as const
                          ).map((option) => {
                            const disabled = option.id === "support" && selectedAlgorithmIds.length <= 1;
                            const activeWidth = selectedAlgorithmIds.length > 1 ? widthBy : "evidence";
                            const selected = activeWidth === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                disabled={disabled}
                                onClick={() => setWidthBy(option.id)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                  selected
                                    ? "bg-[#eef6fb] text-[#1b75a6]"
                                    : "text-slate-700 hover:bg-slate-50"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="block text-xs font-bold">{option.label}</span>
                                  <span className="block text-[11px] text-slate-500">{option.sub}</span>
                                </span>
                                {selected ? (
                                  <span className="text-xs font-bold text-[#1b75a6]" aria-hidden="true">✓</span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
            {tableMode && networkLayout === "circos" && genomeReference && nodes.length > 0 ? (
              <div
                className="grn-canvas-legend absolute bottom-3.5 right-3.5 z-20 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-[11.5px] text-slate-600 shadow-sm backdrop-blur-sm"
                aria-label="Circos legend and edge filter"
              >
                <CircosKey />
                <span className="hidden h-3.5 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
                <div className="inline-flex items-center">
                  {linkFilter("inline")}
                </div>
              </div>
            ) : null}
          </div>
          {tableMode ? (tableOpen ? (
            <>
              <div className="grn-split-handle" role="separator" aria-orientation="vertical" aria-label="Resize table" tabIndex={0}
                onPointerDown={startResize}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") setTableWidth((w) => Math.min(900, w + 24));
                  if (event.key === "ArrowRight") setTableWidth((w) => Math.max(340, w - 24));
                }} />
              <NetworkTablePanel
                edges={circosView?.edges ?? visibleEdges}
                nodes={circosView?.nodes ?? nodes}
                methodCount={selectedAlgorithmIds.length}
                selectedGene={selectedVisibleNode?.id ?? null}
                selectedEdgeKey={selectedEdge?.key ?? null}
                onSelectGene={(id) => { if (id) selectGene(id); else clearSelection(); }}
                onSelectEdge={(key) => { if (key) selectEdge(key); else clearSelection(); }}
                onHoverEdge={setHoveredEdgeKey}
                onHighlightEdges={setHighlightedEdgeKeys}
                onHide={() => { setTableOpen(false); setHoveredEdgeKey(null); setHighlightedEdgeKeys(null); }}
                onFocus={(id) => { focus(id); clearSelection(); }}
                palette={figurePalette}
                edgeHoverHint={networkLayout !== "circos"}
                contextKey={circosView?.focus ? circosView.focus.kind === "chromosome" ? circosView.focus.chromosome : circosView.focus.bundleKey : undefined}
                onOverview={networkLayout === "circos" ? () => selectCircosFocus(null) : undefined}
                contextHeader={circosSummary && circosView?.focus ? <div className="circos-panel-context">
                  <span>{circosFocusLabel(circosSummary, circosView.focus)}</span>
                  <button type="button" className="tp-x" aria-label="Clear chromosome or ribbon selection" onClick={() => selectCircosFocus(null)}>✕</button>
                </div> : undefined}
                overviewContent={circosSummary && genomeReference ? <CircosOverview
                  summary={circosSummary}
                  reference={genomeReference}
                  focus={circosView?.focus ?? null}
                  onFocus={selectCircosFocus}
                  onSelectGene={selectGene}
                  onSelectEdge={selectEdge}
                /> : undefined}
              />
            </>
          ) : (
            <button type="button" className="tp-hide tp-show" onClick={() => setTableOpen(true)} aria-label="Show panel" title="Show panel">⟨</button>
          )) : useNewCanvas ? (
            <NetworkInspectorPanel
              node={selectedVisibleNode}
              edge={selectedEdge}
              methodCount={selectedAlgorithmIds.length}
              onClose={clearSelection}
              onFocus={id => { focus(id); clearSelection(); }}
            />
          ) : (
          <NetworkInspector
            edge={selectedEdge}
            node={selectedVisibleNode}
            nodes={networkNodes}
            edges={edges}
            methods={selectedAlgorithmIds}
            highlightedMethod={effectiveHighlight}
            onHighlight={setHighlightedMethod}
            onSelectEdge={selectEdge}
            onSelectGene={selectGene}
            onFocus={focus}
            onClose={clearSelection}
            canPerturb={
              props.cellOracleReady &&
              !!selectedGene &&
              props.perturbationGenes.includes(selectedGene)
            }
            onPerturb={props.onOpenPerturbation}
          />
          )}
        </div>
        {showHelp && (
          <NetworkHelpModal
            galaxy={useNewCanvas && networkLayout !== "circos"}
            onClose={() => setShowHelp(false)}
            isClosing={false}
          />
        )}
      </section>
    </div>
  );
}
