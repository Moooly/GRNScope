"use client";

import { useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithRef, type ReactNode } from "react";
import { chartDelay, hasPlayed, markPlayed } from "./scrollReveal";

const entrance = {
  up: [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }],
  right: [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
  left: [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
  pop: [{ transform: "scale(0)" }, { transform: "scale(1)" }],
  fade: [{ opacity: 0 }, { opacity: 1 }],
  sweep: [{ clipPath: "inset(-12px 100% -12px -12px) stroke-box" }, { clipPath: "inset(-12px -12px -12px -12px) stroke-box" }],
};

/** An arrow grows out of its tail, the start of its line. */
function growArrow(arrow: Element) {
  const line = arrow.querySelector("line");
  const x = Number(line?.getAttribute("x1")), y = Number(line?.getAttribute("y1"));
  const at = (scale: number) => ({ transform: `translate(${x}px, ${y}px) scale(${scale}) translate(${-x}px, ${-y}px)` });
  return [at(0), at(1)];
}

function enter(mark: Element, delay: number) {
  const kind = (mark as HTMLElement | SVGElement).dataset.plotEnter;
  const frames = kind === "arrow" ? growArrow(mark) : entrance[kind as keyof typeof entrance];
  if (!frames) return null;
  // A line is drawn after the context it is drawn over.
  const line = kind === "sweep";
  return mark.animate(frames, {
    duration: line ? 720 : 520, delay: delay + (line ? 140 : 0),
    easing: "cubic-bezier(.2,.7,.25,1)", fill: "backwards",
  });
}

type Reveal = (plot: Element, delay: number) => Animation[];

function useFigureReveal<T extends Element>(reveal?: Reveal) {
  const customReveal = useEffectEvent((plot: Element, delay: number) => reveal?.(plot, delay));
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const plot = ref.current;
    if (!plot?.closest(".grn-results") || typeof IntersectionObserver === "undefined" ||
        typeof window.matchMedia !== "function" || typeof plot.animate !== "function") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || !reduced.addEventListener || !plot.querySelector("[data-plot-enter]")) return;

    // The same figure in the same card plays once; another lineage or run,
    // which carries another name, plays too.
    const card = plot.closest<HTMLElement>("[data-reveal]")?.dataset.reveal;
    const name = plot.getAttribute("data-figure") ?? plot.closest("svg")?.getAttribute("aria-label") ?? "";
    const memory = card === undefined ? null : `${card}|${name}`;
    if (memory !== null && hasPlayed(memory)) return;

    const animations: Animation[] = [];
    const observer = new IntersectionObserver(entries => {
      // Wait for enough of the plot to see the movement. Cap the height
      // for tall heatmaps and ignore horizontal clipping on narrow screens.
      const entry = entries[entries.length - 1];
      const visibleHeight = Math.min(entry.boundingClientRect.height * 0.45, 120, window.innerHeight * 0.25);
      if (!plot.hasAttribute("data-awaiting-view") || !entry.isIntersecting ||
          entry.intersectionRect.height < visibleHeight) return;
      observer.disconnect();
      plot.removeAttribute("data-awaiting-view");
      if (memory !== null) markPlayed(memory);
      if (reduced.matches) return;
      const delay = chartDelay(plot);
      const custom = customReveal(plot, delay);
      if (custom) animations.push(...custom);
      else {
        // One mark after another, but never a long wait for the last one.
        const marks = plot.querySelectorAll("[data-plot-enter]");
        const step = Math.min(45, 380 / marks.length);
        marks.forEach((mark, index) => {
          const animation = enter(mark, delay + index * step);
          if (animation) animations.push(animation);
        });
      }
      void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
        reduced.removeEventListener("change", finish);
        animations.length = 0;
      });
    }, { threshold: [0, 0.001, 0.005, 0.01, 0.02, 0.04, 0.08, 0.12, 0.18, 0.25, 0.35, 0.45, 0.5, 0.6, 1] });

    function finish() {
      observer.disconnect();
      plot?.removeAttribute("data-awaiting-view");
      for (const animation of animations) animation.cancel();
      animations.length = 0;
    }
    plot.setAttribute("data-awaiting-view", "");
    observer.observe(plot);
    reduced.addEventListener("change", finish);
    return () => {
      reduced.removeEventListener("change", finish);
      finish();
    };
  }, []);
  return ref;
}

// Keep the existing SVG ref available to the download controls.
export function FigureSvg({ ref, reveal, ...props }: ComponentPropsWithRef<"svg"> & { reveal?: Reveal }) {
  const svg = useFigureReveal<SVGSVGElement>(reveal);
  useImperativeHandle(ref, () => svg.current!, [svg]);
  return <svg {...props} ref={svg} />;
}

// Part of a figure that enters on its own, such as one histogram of several.
export function FigureLayer({ name, children }: { name?: string; children: ReactNode }) {
  const layer = useFigureReveal<SVGGElement>();
  return <g ref={layer} data-figure={name}>{children}</g>;
}

// A figure made of page elements rather than SVG.
export function FigureBox({ name, ...props }: ComponentPropsWithRef<"div"> & { name: string }) {
  const box = useFigureReveal<HTMLDivElement>();
  return <div {...props} ref={box} data-figure={name} />;
}
