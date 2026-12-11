"use client";

import { useCallback, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * A figure or table that may be wider than its card. When it is, the cut edge
 * fades out so the reader can see there is more, the keyboard can scroll it,
 * and a figure's row names (its first `stickyWidth` pixels) stay in place.
 */
export default function ScrollX({
  label,
  stickyWidth = 0,
  className = "",
  scrollerClassName = "",
  style,
  measure,
  children,
}: {
  label: string;
  stickyWidth?: number;
  className?: string;
  scrollerClassName?: string;
  style?: CSSProperties;
  measure?: (node: HTMLDivElement | null) => void;
  children: ReactNode;
}) {
  const copyId = useId();
  const [state, setState] = useState({ overflows: false, atEnd: true, scrolled: false, height: 0 });
  const update = useRef<(() => void) | null>(null);

  const scroller = useCallback(
    (node: HTMLDivElement | null) => {
      measure?.(node);
      if (!node) return;
      const read = () => {
        const figure = node.querySelector<SVGSVGElement>("svg[role]");
        if (figure && !figure.id) figure.id = copyId;
        const next = {
          overflows: node.scrollWidth > node.clientWidth + 2,
          atEnd: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2,
          scrolled: node.scrollLeft > 0,
          height: figure?.getBoundingClientRect().height ?? 0,
        };
        setState((current) =>
          current.overflows === next.overflows && current.atEnd === next.atEnd &&
          current.scrolled === next.scrolled && current.height === next.height
            ? current
            : next,
        );
      };
      update.current = read;
      const observer = new ResizeObserver(read);
      observer.observe(node);
      for (const child of node.children) observer.observe(child);
      return () => {
        observer.disconnect();
        update.current = null;
        measure?.(null);
      };
    },
    [copyId, measure],
  );

  return (
    <div className={`relative min-w-0 ${className}`} style={style}>
      <div
        ref={scroller}
        className={`overflow-x-auto ${scrollerClassName}`}
        onScroll={() => update.current?.()}
        {...(state.overflows ? { tabIndex: 0, role: "region", "aria-label": label } : null)}
      >
        {state.overflows && stickyWidth > 0 && state.height > 0 ? (
          <div aria-hidden="true" className="pointer-events-none sticky left-0 z-10 h-0 w-0">
            <svg
              width={stickyWidth}
              height={state.height}
              className={`absolute left-0 top-0 bg-white ${state.scrolled ? "shadow-[6px_0_10px_-6px_rgba(15,23,42,0.18)]" : ""}`}
            >
              <use href={`#${copyId}`} />
            </svg>
          </div>
        ) : null}
        {children}
      </div>
      {state.overflows && !state.atEnd ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-white to-transparent"
        />
      ) : null}
    </div>
  );
}
