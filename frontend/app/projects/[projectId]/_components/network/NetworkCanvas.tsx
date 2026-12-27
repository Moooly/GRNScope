"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import cytoscape, { type Core } from "cytoscape";
import { buildCircularPositions, buildConcentricPositions, buildHierarchicalPositions } from "../networkGraphLayouts";
import type { NetworkGraphProps } from "../networkGraphTypes";
import { NETWORK_SCALE, PALETTES, DEFAULT_PALETTE } from "./theme";
import { buildNetworkStylesheet } from "./stylesheet";
import { applyLabelBudget, placeGeneLabel, placeLinkLabel, type GeneLabelGeometry, type LinkLabelGeometry } from "./labels";
import { galaxyElements, galaxySignature, galaxyInput, galaxyInputFromElements } from "./model";
import { applyPresentation } from "./presentation";
import { applyNetworkSpacing, spacePresetPositions } from "./spacing";
import type { GalaxyResult, Point } from "./galaxyGeometry";
import { hasPlayed, markPlayed } from "../scrollReveal";
import { passesEffect, type EdgeWidthBy, type EffectFilter, type NodeSizeBy } from "./encoding";
import { hasDirection } from "../networkVisualEncoding";
import { COMMUNITY_PAD, communityColor, communityMarkup, graphCommunities } from "./communities";

export function fitNetwork(cy: Core) {
  if (cy.destroyed() || cy.nodes().empty()) return;
  const community = cy.scratch("community") as number | undefined;
  const groups = cy.scratch("communities") as ReadonlyMap<string, number> | undefined;
  const members = community === undefined ? cy.nodes() : cy.nodes().filter(n => groups?.get(n.id()) === community);
  const box=(members.empty() ? cy.nodes() : members).boundingBox({ includeLabels: false, includeOverlays: false });
  // Community areas reach past the genes; keep them clear of the legend too.
  if (cy.scratch("communities")) {
    box.x1-=COMMUNITY_PAD; box.y1-=COMMUNITY_PAD; box.w+=2*COMMUNITY_PAD; box.h+=2*COMMUNITY_PAD;
  }
  const padding=Math.min(NETWORK_SCALE.fitPadding, cy.width()*0.13);
  // Room for the label above the highest community.
  const head=groups ? 24 : 0;
  const closest=community !== undefined ? 1.5 : cy.nodes().length <= 40 ? 2.5 : NETWORK_SCALE.maxFitZoom;
  const zoom=Math.max(cy.minZoom(), Math.min(closest,(cy.width()-2*padding)/Math.max(1,box.w),(cy.height()-head-2*NETWORK_SCALE.fitPadding)/Math.max(1,box.h)));
  cy.viewport({zoom,pan:{x:cy.width()/2-(box.x1+box.w/2)*zoom,y:(cy.height()+head)/2-(box.y1+box.h/2)*zoom}});
  cy.scratch("galaxyFitZoom", cy.zoom());
  cy.scratch("galaxyCameraTouched", false);
  applyPresentation(cy, true);
}

function select(cy: Core, props: NetworkGraphProps) {
  const { selectedGene, selectedEdgeKey, community, communities } = props;
  cy.batch(() => {
    cy.elements().removeClass("traced traced-neighbour muted");
    const focus = selectedEdgeKey ? cy.$id(selectedEdgeKey) : selectedGene ? cy.$id(selectedGene) : cy.collection();
    if (focus.empty()) {
      if (!community) return;
      const outside = cy.nodes().filter(n => communities?.get(n.id()) !== community);
      outside.union(outside.connectedEdges()).addClass("muted");
      return;
    }
    const neighborhood = selectedEdgeKey ? focus.union(focus.connectedNodes()) : focus.closedNeighborhood();
    focus.addClass("traced");
    neighborhood.difference(focus).addClass("traced-neighbour");
    cy.elements().difference(neighborhood).addClass("muted");
  });
  applyLabelBudget(cy);
}

/** Show only links of one effect. Positions never change, so the reader can
 * flip between effects and compare; a gene left without links fades. */
function applyEffect(cy: Core, effect: EffectFilter, visibleKeys?: ReadonlySet<string> | null) {
  if (cy.destroyed()) return;
  cy.scratch("effectFilter", effect);
  cy.batch(() => {
    cy.edges().forEach(e => { const hidden = !passesEffect(Number(e.data("sign")), effect) || Boolean(visibleKeys && !visibleKeys.has(e.id())); if (Boolean(e.data("effectHidden")) !== hidden) e.data("effectHidden", hidden); });
    cy.nodes().forEach(n => { const faded = (effect !== "all" || Boolean(visibleKeys)) && n.connectedEdges().every(e => Boolean(e.data("effectHidden"))); if (Boolean(n.data("effectFaded")) !== faded) n.data("effectFaded", faded); });
  });
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;


/** Hover label: text plus the rendered geometry of what is hovered, so the
 * label can sit beside it instead of on top of it. */
type HoverTip =
  | (LinkLabelGeometry & { kind: "link"; from: string; to: string; mark: string; evidence: string })
  | (GeneLabelGeometry & { kind: "gene"; gene: string; regulates: number; regulatedBy: number; unknown: number; partners: number });

function clearFocus(cy: Core) {
  const bright = cy.scratch("focusMembers") as cytoscape.CollectionReturnValue | null;
  if (!bright) return;
  cy.batch(() => {
    bright.removeClass("focus-end focus-edge focus-link hovered");
    cy.elements(".focus-dim").removeClass("focus-dim");
  });
  cy.removeScratch("focusMembers");
  cy.removeScratch("focusTarget");
}

function updateFocus(cy: Core, target: cytoscape.NodeSingular | cytoscape.EdgeSingular, members: cytoscape.CollectionReturnValue, style: () => void) {
  const previous = cy.scratch("focusMembers") as cytoscape.CollectionReturnValue | null;
  cy.batch(() => {
    if (previous) previous.removeClass("focus-end focus-edge focus-link hovered").addClass("focus-dim");
    else cy.elements().addClass("focus-dim");
    members.removeClass("focus-dim");
    target.addClass("hovered");
    style();
  });
  cy.scratch("focusMembers", members);
  cy.scratch("focusTarget", target);
}

/** A hovered gene is put in focus, in the same language as a hovered link: the
 * gene, its partners and its links stay; everything else fades; its links turn
 * dark on a white casing; a label counts whom it regulates and is regulated by. */
function focusGene(cy: Core, node: cytoscape.NodeSingular | null): HoverTip | null {
  if (!node || node.removed()) { clearFocus(cy); return null; }
  const links = node.connectedEdges().filter(e => !e.data("effectHidden")) as unknown as cytoscape.EdgeCollection;
  const partners = links.connectedNodes();
  const others = partners.not(node) as unknown as cytoscape.NodeCollection;
  updateFocus(cy, node, links.union(partners).union(node), () => {
    links.addClass("focus-link");
    partners.union(node).addClass("focus-end");
  });
  const out = new Set<string>(), inn = new Set<string>(), unknown = new Set<string>();
  links.forEach(e => {
    const other = e.source().same(node) ? e.target().id() : e.source().id();
    const direction = Number(e.data("direction"));
    if (direction === 0) { unknown.add(other); return; }
    const regulator = direction === -1 ? e.target() : e.source();
    (regulator.same(node) ? out : inn).add(other);
  });
  const p = node.renderedPosition();
  return { kind: "gene", gene: node.id(), regulates: out.size, regulatedBy: inn.size, unknown: unknown.size,
    partners: others.length,
    x: p.x, y: p.y, r: node.renderedOuterWidth() / 2,
    links: links.map(e => { const a = e.source().renderedPosition(), b = e.target().renderedPosition(); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }; }),
    genes: others.map(n => ({ ...n.renderedPosition(), r: n.renderedOuterWidth() / 2 })) };
}

/** A hovered link (on the canvas or as a table row) is put in focus: every
 * other link and gene fades, the link turns dark and thick, its two genes keep
 * full strength with bold names, and a label names it. */
function focusEdge(cy: Core, edge: cytoscape.EdgeSingular | null): HoverTip | null {
  if (!edge || edge.removed()) { clearFocus(cy); return null; }
  const ends = edge.connectedNodes();
  updateFocus(cy, edge, ends.union(edge), () => {
    edge.addClass("focus-edge");
    ends.addClass("focus-end");
  });
  const a = edge.source().renderedPosition(), b = edge.target().renderedPosition();
  const mid = edge.renderedMidpoint();
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // Normal to the link, pointing up (or right for a vertical link) first.
  let nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
  if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
  const reversed = Number(edge.data("direction")) === -1;
  const sign = Number(edge.data("sign"));
  return { kind: "link", x: mid.x, y: mid.y, nx, ny, halfWidth: (Number(edge.data("focusEdgeWidth")) || Number(edge.data("width")) * 2.2) * cy.zoom() / 2,
    ends: [{ ...a, r: edge.source().renderedOuterWidth() / 2 }, { ...b, r: edge.target().renderedOuterWidth() / 2 }],
    from: reversed ? edge.target().id() : edge.source().id(), to: reversed ? edge.source().id() : edge.target().id(),
    mark: Number(edge.data("direction")) === 0 ? "—" : sign === -1 ? "⊣" : "→", evidence: Number(edge.data("evidence")).toFixed(2) };
}

const OPENING = "network-opening";

/** On opening, a gene grows out of the best-connected gene it is linked to; the
 * hubs themselves are already in place. */
function hubOf(n: cytoscape.NodeSingular): Point | null {
  const degree = n.degree(false);
  let hub: cytoscape.NodeSingular | null = null;
  n.neighborhood("node").forEach(other => {
    if (other.degree(false) > (hub ?? n).degree(false)) hub = other as cytoscape.NodeSingular;
  });
  return hub && degree < (hub as cytoscape.NodeSingular).degree(false) ? { ...(hub as cytoscape.NodeSingular).position() } : null;
}

/** Genes glide to a new arrangement instead of jumping. A gene that was on
 * screen starts where the reader last saw it; a new gene grows out from the
 * middle of the figure. The camera is already at its final fit. */
function glide(cy: Core, previous: Map<string, Point>, done: () => void) {
  // A background tab does not animate; place the genes directly there.
  // The opening view plays once per visit, and only while it stays smooth.
  const opening = previous.size === 0;
  if (prefersReducedMotion() || cy.nodes().length > 80 || document.hidden ||
      (opening && hasPlayed(OPENING))) { done(); return; }
  if (opening) markPlayed(OPENING);
  const zoom = cy.zoom(), pan = cy.pan();
  const box = cy.nodes().boundingBox({ includeLabels: false });
  const centre = { x: box.x1 + box.w / 2, y: box.y1 + box.h / 2 };
  cy.scratch("galaxyAnimating", true);
  const hubs = new Map(opening ? cy.nodes().map(n => [n.id(), hubOf(n)]) : []);
  let pending = 0;
  const finishOne = () => { if (--pending === 0 && !cy.destroyed()) { cy.scratch("galaxyAnimating", false); applyLabelBudget(cy); done(); } };
  cy.nodes().forEach(n => {
    const target = { ...n.position() }, seen = previous.get(n.id());
    const hub = hubs.get(n.id());
    const start = seen ? { x: (seen.x - pan.x) / zoom, y: (seen.y - pan.y) / zoom }
      : opening ? hub ? { x: hub.x + (target.x - hub.x) * 0.3, y: hub.y + (target.y - hub.y) * 0.3 } : target
      : { x: centre.x + (target.x - centre.x) * 0.55, y: centre.y + (target.y - centre.y) * 0.55 };
    n.position(start);
    pending++;
    n.animate({ position: target }, { duration: 160, easing: "ease-out-cubic", complete: finishOne });
  });
  if (!pending) { cy.scratch("galaxyAnimating", false); done(); return; }
  // If the tab is hidden mid-glide, finish at the final positions.
  setTimeout(() => { if (!cy.destroyed() && cy.scratch("galaxyAnimating")) cy.nodes().stop(true, true); }, 400);
}

/** Worker-owned geometry; the visible graph owns camera and interaction. */
function NetworkCanvas(props: NetworkGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const communityRef = useRef<SVGSVGElement | null>(null);
  const coreRef = useRef<Core | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const revision = useRef(0);
  const latest = useRef(props);
  const busy = useRef(false);
  const [arranging, setArranging] = useState(false);
  const [error, setError] = useState("");
  const [rendered, setRendered] = useState({ nodes: 0, edges: 0, neighborhoods: 0 });
  const [pins, setPins] = useState<string[]>([]);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);
  const scheduleHover = useRef<(target: cytoscape.SingularElementReturnValue | null) => void>(() => {});
  const hoverTipRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = hoverTipRef.current, parent = el?.offsetParent as HTMLElement | null;
    if (!el || !hoverTip || !parent) return;
    const bounds = { width: parent.clientWidth, height: parent.clientHeight };
    const { left, top } = hoverTip.kind === "gene"
      ? placeGeneLabel(hoverTip, el.offsetWidth, el.offsetHeight, bounds)
      : placeLinkLabel(hoverTip, el.offsetWidth, el.offsetHeight, bounds);
    el.style.left = `${left}px`; el.style.top = `${top}px`; el.style.visibility = "visible";
  }, [hoverTip]);
  const stopWorker = useCallback(() => {
    ++revision.current;
    workerRef.current?.terminate();
    workerRef.current = null;
    clearTimeout(timeoutRef.current);
  }, []);
  useEffect(() => { latest.current = props; });
  // Targets and regulators need directed links; without any, size by all connections.
  const hasDirected = useMemo(() => props.edges.some(e => hasDirection(e)), [props.edges]);
  const sizeBy: NodeSizeBy = hasDirected ? props.sizeBy ?? "all" : "all";
  const widthBy: EdgeWidthBy = props.widthBy ?? "evidence";
  const methodCount = props.methodCount ?? 1;
  const nodeMin = PALETTES[props.palette ?? DEFAULT_PALETTE].nodeMin;
  const options = useMemo(() => ({ sizeBy, widthBy, methodCount, nodeMin }), [sizeBy, widthBy, methodCount, nodeMin]);
  const signature = useMemo(() => galaxySignature(props.nodes, props.edges, props.layout, sizeBy), [props.nodes, props.edges, props.layout, sizeBy]);
  const elements = useMemo(() => galaxyElements(props.nodes, props.edges, options), [props.nodes, props.edges, options]);

  // Scrolling over the network scrolls the page; only a pinch (trackpad pinch
  // arrives as a ctrl+wheel event) or Ctrl/⌘+wheel zooms. Mouse users have the
  // −/+/Fit buttons. A window capture listener runs before Cytoscape's own
  // wheel handler, so stopping plain wheel events here keeps them from zooming
  // while leaving the browser's default page scroll untouched.
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      const el = containerRef.current;
      if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
      if (event.ctrlKey || event.metaKey) return;
      event.stopPropagation();
    };
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => window.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const cy = cytoscape({
      container: containerRef.current, elements: [], style: buildNetworkStylesheet(PALETTES[latest.current.palette ?? DEFAULT_PALETTE]),
      layout: { name: "preset" }, minZoom: NETWORK_SCALE.minZoom, maxZoom: NETWORK_SCALE.maxZoom,
      pixelRatio: "auto", textureOnViewport: false, motionBlur: false,
      selectionType: "single", boxSelectionEnabled: false,
    });
    coreRef.current = cy;
    cy.scratch("galaxy", true);
    cy.scratch("palette", latest.current.palette ?? DEFAULT_PALETTE);
    // Straight links; only parallel or reciprocal records get separate lanes.
    cy.scratch("curvedLinks", false);
    latest.current.onGraphReady?.(cy);
    cy.on("tap", "node", e => { latest.current.onSelectEdge(null); latest.current.onSelectGene(e.target.id()); });
    cy.on("tap", "edge", e => { latest.current.onSelectGene(null); latest.current.onSelectEdge(e.target.id()); });
    // A tap on a community's area opens it, and a tap outside every area closes it.
    const communityAt = (point: Point) => {
      for (const area of communityRef.current?.querySelectorAll<SVGGElement>("g[data-community]") ?? []) {
        const inside = [...area.querySelectorAll<SVGGeometryElement>("path, circle")].some(shape => {
          const at = new DOMPoint(point.x, point.y);
          return shape.isPointInFill(at) && shape.getAttribute("fill") !== "none" || shape.isPointInStroke(at);
        });
        if (inside) return Number(area.dataset.community);
      }
      return null;
    };
    cy.on("tap", e => {
      if (e.target !== cy) return;
      const { selectedGene, selectedEdgeKey, community, onSelectGene, onSelectEdge, onSelectCommunity } = latest.current;
      if (selectedGene || selectedEdgeKey) { onSelectGene(null); onSelectEdge(null); return; }
      const group = communityAt(e.position);
      onSelectCommunity?.(group === community ? null : group);
    });
    cy.on("mousemove", e => {
      if (containerRef.current) containerRef.current.style.cursor = e.target === cy && communityAt(e.position) !== null ? "pointer" : "";
    });
    let hoverFrame = 0;
    let nextHover: cytoscape.SingularElementReturnValue | null = null;
    scheduleHover.current = target => {
      nextHover = target;
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const target = nextHover;
        if (cy.destroyed()) return;
        setHoverTip(target?.isNode() ? focusGene(cy, target) : focusEdge(cy, target as cytoscape.EdgeSingular | null));
      });
    };
    cy.on("mouseover", "node, edge", e => scheduleHover.current(e.target));
    cy.on("mouseout", "node, edge", () => scheduleHover.current(null));
    let frame = 0;
    cy.on("zoom pan", () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (cy.destroyed() || busy.current) return;
        applyPresentation(cy);
        // Keep the hover label beside what is hovered while the view moves.
        const focused = cy.scratch("focusTarget") as cytoscape.NodeSingular | cytoscape.EdgeSingular | undefined;
        if (focused && !focused.removed()) setHoverTip(focused.isNode() ? focusGene(cy, focused) : focusEdge(cy, focused as cytoscape.EdgeSingular));
      });
    });
    cy.on("dragpan scrollzoom", () => cy.scratch("galaxyCameraTouched", true));
    cy.on("dragfree", "node", () => {
      if (busy.current) return;
      const input = galaxyInput(cy);
      const positions: Record<string, Point> = {};
      cy.nodes().forEach(n => { positions[n.id()] = { ...n.position() }; });
      workerRef.current?.postMessage({ id: ++revision.current, input, positions });
      applyLabelBudget(cy);
    });
    const observer = new ResizeObserver(() => {
      const el = containerRef.current;
      if (cy.destroyed() || !el || el.clientWidth === 0 || el.clientHeight === 0) return;
      cy.resize();
      if (!busy.current && !cy.scratch("galaxyCameraTouched")) fitNetwork(cy);
    });
    observer.observe(containerRef.current);
    return () => {
      stopWorker();
      observer.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(hoverFrame);
      scheduleHover.current = () => {};
      latest.current.onGraphReady?.(null);
      cy.destroy(); coreRef.current = null;
    };
  }, [stopWorker]);

  const elementsRef = useRef(elements);
  useEffect(() => { elementsRef.current = elements; }, [elements]);

  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    clearTimeout(timeoutRef.current);
    // A running layout is synchronous inside the worker. Discard superseded
    // work so a rapid filter change never waits behind obsolete layouts.
    if (busy.current) {
      workerRef.current?.terminate();
      workerRef.current = null;
    }
    const id = ++revision.current;
    const next = elementsRef.current;
    const hasNodes = latest.current.nodes.length > 0;
    busy.current = hasNodes;
    cy.scratch("galaxyBusy", hasNodes);
    // Publish the external worker's lifecycle after this synchronization pass.
    queueMicrotask(() => {
      if (cy.destroyed() || id !== revision.current) return;
      setArranging(busy.current);
      if (busy.current) setError("");
      if (!hasNodes) setRendered({ nodes: 0, edges: 0, neighborhoods: 0 });
    });
    if (!hasNodes) {
      clearFocus(cy);
      scheduleHover.current(null);
      cy.elements().remove();
      return;
    }
    // Keep the previous view visible until a complete new arrangement arrives.
    const input = galaxyInputFromElements(next, cy.width() || 800, cy.height() || 560, cy.scratch("curvedLinks") === true);
    const { nodes, edges, layout } = latest.current;
    const positions = layout === "force" ? undefined : layout === "hierarchical"
      ? buildHierarchicalPositions(nodes, edges) : layout === "concentric"
      ? buildConcentricPositions(nodes, edges) : buildCircularPositions(nodes, edges);
    let initial = true;
    let previous = new Map<string, Point>();
    const finish = (result: GalaxyResult) => {
      clearTimeout(timeoutRef.current);
      cy.batch(() => {
        if (initial) {
          // Remember where each gene sat on screen, so it can glide from there.
          previous = new Map(cy.nodes().map(n => [n.id(), { ...n.renderedPosition() }]));
          clearFocus(cy);
          setHoverTip(null);
          cy.elements().remove();
          cy.add(elementsRef.current);
          cy.nodes().positions(n => result.positions[n.id()] ?? { x: 0, y: 0 });
          cy.nodes().forEach(n => { n.data({ layoutNeighborhood: result.neighborhoods?.[n.id()] ?? "", layoutAnchor: result.neighborhoods?.[n.id()] === n.id() }); });
          cy.edges().forEach(e => { e.data("crossNeighborhood", Boolean(e.source().data("layoutNeighborhood") && e.source().data("layoutNeighborhood") !== e.target().data("layoutNeighborhood"))); });
          const neighborhoods = new Set(Object.values(result.neighborhoods ?? {})).size;
          cy.scratch("galaxyNeighborhoods", neighborhoods);
          setRendered({ nodes: cy.nodes().length, edges: cy.edges().length, neighborhoods });
        }
        const occluded = new Set(result.occluded ?? []);
        cy.edges().forEach(e => {
          e.data("occluded", occluded.has(e.id()));
          const route = result.routes[e.id()];
          if (route) e.data({ routeDistances: route.distances, routeWeights: route.weights });
          else e.removeData("routeDistances routeWeights");
        });
      });
      busy.current = false; cy.scratch("galaxyBusy", false); setArranging(false);
      if (initial) {
        cy.scratch("publicationSpacing", 1);
        fitNetwork(cy);
        // The layout itself is sparse (fixed edge length); spacing is a
        // reader's choice from the Display menu and survives re-layouts.
        const chosen = latest.current.spacing ?? 100;
        if (chosen !== 100) applyNetworkSpacing(cy, chosen / 100);
        select(cy, latest.current);
        applyEffect(cy, latest.current.effect ?? "all", latest.current.visibleEdgeKeys);
        glide(cy, previous, () => {});
      } else applyPresentation(cy, true);
      initial = false;
    };
    const fail = (message: string) => {
      clearTimeout(timeoutRef.current);
      workerRef.current?.terminate(); workerRef.current = null;
      setError(message);
      const fallback = spacePresetPositions(input.nodes, buildCircularPositions(nodes, edges));
      finish({ positions: fallback, routes: {}, components: 0 });
    };
    const listeners = new AbortController();
    try {
      // Reuse one persistent worker across layout/filter changes instead of
      // paying Worker spawn + module parse overhead on every button click.
      const worker = workerRef.current ?? new Worker(new URL("./galaxy.worker.ts", import.meta.url), { type: "module" });
      workerRef.current = worker;
      worker.addEventListener("message", (event: MessageEvent<{ id: number; result?: GalaxyResult; error?: string }>) => {
        if (cy.destroyed() || event.data.id !== revision.current) return;
        if (event.data.result) finish(event.data.result);
        else fail(event.data.error ?? "The layout could not finish. Try resetting it.");
      }, { signal: listeners.signal });
      worker.addEventListener("error", () => {
        if (!cy.destroyed() && workerRef.current === worker) fail("The layout could not load. Try resetting it.");
      }, { signal: listeners.signal });
      worker.postMessage({ id, input, positions: positions ? spacePresetPositions(input.nodes, positions) : undefined });
      timeoutRef.current = setTimeout(() => {
        if (!cy.destroyed() && initial && id === revision.current) fail("This arrangement took too long. Showing a circular fallback; use Reset layout to retry.");
      }, 45000);
    } catch { fail("The layout could not start. Try resetting it."); }
    return () => {
      listeners.abort();
      clearTimeout(timeoutRef.current);
    };
  }, [signature, props.layoutNonce]);

  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    cy.scratch("networkEncoding", options);
    if (busy.current) return;
    cy.batch(() => elements.forEach(element => {
      const item = cy.$id(String(element.data.id));
      if (item.empty()) return;
      const labelSize = item.data("labelSize");
      item.data(element.data);
      if (item.isNode() && labelSize) item.data("labelSize", labelSize);
    }));
    select(cy, latest.current);
    applyPresentation(cy, true);
  }, [elements, options]);

  // Selection changes only update highlight classes (no full data rewrite).
  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed() || busy.current) return;
    select(cy, latest.current);
  }, [props.selectedGene, props.selectedEdgeKey]);

  // Opening a community brings it into view; closing it shows the whole network.
  const { community = null } = props;
  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed() || (cy.scratch("community") ?? null) === community) return;
    if (community === null) cy.removeScratch("community"); else cy.scratch("community", community);
    if (busy.current) return;
    select(cy, latest.current);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      if (cy.destroyed()) return;
      // Genes still gliding into place would be measured halfway.
      if (cy.scratch("galaxyAnimating")) { timer = setTimeout(show, 60); return; }
      const from = { zoom: cy.zoom(), pan: { ...cy.pan() } };
      fitNetwork(cy);
      if (prefersReducedMotion() || document.hidden) return;
      const to = { zoom: cy.zoom(), pan: { ...cy.pan() } };
      cy.stop();
      cy.viewport(from);
      cy.animate(to, { duration: 260, easing: "ease-out-cubic", complete: () => { if (!cy.destroyed()) applyPresentation(cy, true); } });
    };
    show();
    return () => clearTimeout(timer);
  }, [community]);

  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed() || busy.current) return;
    applyEffect(cy, props.effect ?? "all", props.visibleEdgeKeys);
  }, [props.effect, props.visibleEdgeKeys, elements]);

  // Community areas sit behind the canvas and follow the genes and the camera.
  const { communities } = props;
  useEffect(() => {
    communityRef.current?.querySelectorAll<SVGElement>("[data-community]").forEach(el => el.classList.toggle("is-faded", community !== null && el.dataset.community !== String(community)));
  }, [community]);
  useEffect(() => {
    const cy = coreRef.current, svg = communityRef.current;
    if (!cy || cy.destroyed() || !svg) return;
    if (!communities) { cy.removeScratch("communities"); svg.replaceChildren(); return; }
    const first = !cy.scratch("communities");
    cy.scratch("communities", communities);
    // Areas that arrive after the genes need a little more room. A running
    // arrangement or glide is left to finish first.
    const refit = setTimeout(() => {
      if (first && !cy.destroyed() && !busy.current && !cy.scratch("galaxyAnimating") && !cy.scratch("galaxyCameraTouched")) fitNetwork(cy);
    }, cy.scratch("galaxyAnimating") ? 450 : 0);
    let frame = 0, stale = true;
    let areas: ReturnType<typeof graphCommunities> = [];
    const draw = () => {
      frame = 0;
      if (cy.destroyed()) return;
      const zoom = cy.zoom(), pan = cy.pan();
      if (stale) {
        stale = false;
        areas = graphCommunities(cy, communities);
        svg.innerHTML = `<g>${communityMarkup(areas)}</g>${areas.map(a => `<text data-community="${a.group}" text-anchor="middle" fill="${communityColor(a.group)}">C${a.group}</text>`).join("")}`;
        const open = latest.current.community;
        if (open) svg.querySelectorAll<SVGElement>("[data-community]").forEach(el => el.classList.toggle("is-faded", el.dataset.community !== String(open)));
      }
      svg.firstElementChild?.setAttribute("transform", `translate(${pan.x} ${pan.y}) scale(${zoom})`);
      svg.querySelectorAll("text").forEach((text, i) => {
        text.setAttribute("x", String(areas[i].label.x * zoom + pan.x));
        text.setAttribute("y", String((areas[i].label.y - COMMUNITY_PAD) * zoom + pan.y - 5));
      });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const move = () => { stale = true; schedule(); };
    cy.on("position add remove", move);
    cy.on("viewport resize", schedule);
    schedule();
    return () => {
      clearTimeout(refit);
      cancelAnimationFrame(frame);
      if (!cy.destroyed()) { cy.off("position add remove", move); cy.off("viewport resize", schedule); }
    };
  }, [communities]);

  // Palette comparison: restyle in place, nothing moves.
  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    const palette = props.palette ?? DEFAULT_PALETTE;
    if (cy.scratch("palette") === palette) return;
    cy.scratch("palette", palette);
    cy.style(buildNetworkStylesheet(PALETTES[palette]));
  }, [props.palette]);

  // A hovered table row puts its link in focus, as hovering it on the canvas does.
  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    const edge = props.hoveredEdgeKey ? cy.$id(props.hoveredEdgeKey) : cy.collection();
    scheduleHover.current(edge.nonempty() && edge.isEdge() ? edge : null);
  }, [props.hoveredEdgeKey]);

  // A histogram segment keeps its links at full ink and fades the others.
  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    const keys = props.highlightedEdgeKeys?.length ? new Set(props.highlightedEdgeKeys) : null;
    cy.batch(() => {
      cy.edges().removeClass("group-on group-dim");
      if (keys) cy.edges().forEach(e => { e.addClass(keys.has(e.id()) ? "group-on" : "group-dim"); });
    });
  }, [props.highlightedEdgeKeys, props.edges]);

  // Spacing and Reset layout are driven from the Display menu.
  useEffect(() => {
    const cy = coreRef.current;
    const next = props.spacing ?? 100;
    if (!cy || cy.destroyed() || busy.current) return;
    ++revision.current; // Ignore any routing response from a pre-spacing drag.
    applyNetworkSpacing(cy, next / 100);
    applyPresentation(cy, true);
  }, [props.spacing]);

  useEffect(() => {
    const cy = coreRef.current;
    if (!cy || cy.destroyed()) return;
    cy.scratch("publicationPins", pins);
    applyLabelBudget(cy);
  }, [pins]);

  const visiblePins = pins.filter(id => props.nodes.some(n => n.id === id));
  const selected = props.selectedGene;
  return <>
    <svg ref={communityRef} className="grn-communities" aria-hidden="true" style={{ opacity: arranging ? 0 : 1 }} />
    <div ref={containerRef} className="grn-canvas" role="group" tabIndex={0} aria-busy={arranging} aria-label={`Regulatory network: ${rendered.nodes} genes and ${rendered.edges} relationships. Arrow keys browse genes; Escape clears selection.`}
      onKeyDown={event=>{
        if (arranging) return;
        if(event.key === "Escape") { if (props.selectedGene || props.selectedEdgeKey) { props.onSelectGene(null); props.onSelectEdge(null); } else props.onSelectCommunity?.(null); return; }
        if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
        const ids=[...props.nodes].sort((a,b)=>b.degree-a.degree||a.id.localeCompare(b.id)).map(n=>n.id);
        if(!ids.length) return;
        event.preventDefault();
        const current=props.selectedGene ? ids.indexOf(props.selectedGene) : -1;
        const step=event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
        props.onSelectEdge(null); props.onSelectGene(ids[(current+step+ids.length)%ids.length]);
      }} style={{ background: "transparent", opacity: !arranging ? 1 : rendered.nodes ? 0.55 : 0, transition: "opacity 160ms" }} />
    {/* Two figures, read as figures. The sentence this replaced set the counts
      * in the same small grey type as the words around them, so the numbers --
      * the only part anyone actually reads off a figure caption -- had to be
      * picked out of running text. Here each number carries its own label
      * underneath and the pair is divided by a hairline.
      *
      * The div keeps its class whatever is inside it: the stylesheet uses
      * :has(.galaxy-caption) to tell this canvas from the other layouts. */}
    <div className="galaxy-caption" aria-hidden="true">
      {(props.spacing ?? 100) > 100 && <small>Spaced view · drag the background to pan; Fit view shows all genes</small>}
      {rendered.neighborhoods > 1 && <small>{rendered.neighborhoods} layout groups · spacing reflects connectivity</small>}
    </div>
    {arranging && <div className="galaxy-status" role="status">Arranging neighborhoods…{rendered.nodes > 0 ? " Previous view shown." : ""}</div>}
    {error && <div className="galaxy-error" role="alert">{error}</div>}
    {hoverTip && <div ref={hoverTipRef} className="galaxy-hover-tip" style={{ left: 0, top: 0, visibility: "hidden" }}>{hoverTip.kind === "link"
      ? <><i>{hoverTip.from}</i> {hoverTip.mark} <i>{hoverTip.to}</i> · evidence {hoverTip.evidence}</>
      : <><i>{hoverTip.gene}</i>{hoverTip.regulates + hoverTip.regulatedBy > 0
        ? <> · regulates {hoverTip.regulates} · regulated by {hoverTip.regulatedBy}{hoverTip.unknown > 0 && <> · {hoverTip.unknown} direction unknown</>}</>
        : <> · {hoverTip.partners} {hoverTip.partners === 1 ? "partner" : "partners"}</>}</>}</div>}
    {(selected || visiblePins.length > 0) && <div className="galaxy-controls" aria-label="Label pins">
      {selected && <button type="button" disabled={arranging} aria-pressed={pins.includes(selected)} onClick={() => setPins(current => current.includes(selected) ? current.filter(id => id !== selected) : [...current, selected])}>
        {pins.includes(selected) ? "Unpin" : "Pin"} {selected} label
      </button>}
      {visiblePins.length > 0 && <button type="button" onClick={() => setPins([])} title={visiblePins.join(", ")}>Clear {visiblePins.length} pinned {visiblePins.length === 1 ? "label" : "labels"}</button>}
    </div>}
  </>;
}

export default memo(NetworkCanvas);
