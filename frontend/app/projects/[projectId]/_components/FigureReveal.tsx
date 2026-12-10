"use client";

import { useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithRef, type ReactNode } from "react";

const entrance = {
  up: [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }],
  right: [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
  left: [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
  fade: [{ opacity: 0.15 }, { opacity: 1 }],
  sweep: [{ clipPath: "inset(-12px 100% -12px -12px) stroke-box" }, { clipPath: "inset(-12px -12px -12px -12px) stroke-box" }],
};

type Reveal = (plot: SVGElement) => Animation[];

function useFigureReveal<T extends SVGElement>(reveal?: Reveal) {
  const customReveal = useEffectEvent((plot: SVGElement) => reveal?.(plot));
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const plot = ref.current;
    if (!plot?.closest(".grn-results") || typeof IntersectionObserver === "undefined" ||
        typeof window.matchMedia !== "function" || typeof plot.animate !== "function") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || !reduced.addEventListener || !plot.querySelector("[data-plot-enter]")) return;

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
      if (reduced.matches) return;
      const custom = customReveal(plot);
      if (custom) animations.push(...custom);
      else for (const mark of plot.querySelectorAll<SVGElement>("[data-plot-enter]")) {
        const kind = mark.dataset.plotEnter as keyof typeof entrance;
        animations.push(mark.animate(entrance[kind], { duration: 420, easing: "cubic-bezier(.2,.7,.25,1)" }));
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

// Each histogram in the scrollable network sidebar enters independently.
export function FigureLayer({ children }: { children: ReactNode }) {
  const layer = useFigureReveal<SVGGElement>();
  return <g ref={layer}>{children}</g>;
}
