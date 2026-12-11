import { useLayoutEffect, type RefObject } from "react";

/** What has already played on this visit to the project. Scrolling back, or
 * returning to a tab, shows it at once instead of playing it again. */
const played = new Set<string>();
export const hasPlayed = (key: string) => played.has(key);
export const markPlayed = (key: string) => { played.add(key); };

/** When each card starts moving, so its chart can follow rather than compete. */
const shownAt = new WeakMap<Element, number>();
const CHART_LAG = 220;

export function chartDelay(chart: Element) {
  const card = chart.closest("[data-reveal]");
  if (!card) return 0;
  if (card.hasAttribute("data-awaiting-reveal")) return CHART_LAG;
  const start = shownAt.get(card);
  return start === undefined ? 0 : Math.max(0, start + CHART_LAG - performance.now());
}

/** Cards marked `data-reveal` rise into place the first time they are scrolled
 * to. Everything stays visible if the browser cannot do this or the reader
 * asked for less motion; `data-reveal-fade` cards fade without moving. */
export function useScrollReveal(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined" || typeof MutationObserver === "undefined" ||
        typeof window.matchMedia !== "function" || typeof root.animate !== "function" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // The page header enters first; the opening cards follow it.
    const opening = performance.now() + 160;
    const waiting = new Set<HTMLElement>();

    const visible = new IntersectionObserver(entries => {
      entries
        .filter(entry => entry.isIntersecting && waiting.has(entry.target as HTMLElement))
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
        .forEach((entry, index) => {
          const card = entry.target as HTMLElement;
          const now = performance.now();
          const delay = Math.max(0, opening - now) + Math.min(index, 4) * 80;
          waiting.delete(card);
          visible.unobserve(card);
          markPlayed(card.dataset.reveal!);
          shownAt.set(card, now + delay);
          card.removeAttribute("data-awaiting-reveal");
          card.animate(
            "revealFade" in card.dataset
              ? [{ opacity: 0 }, { opacity: 1 }]
              : [{ opacity: 0, transform: "translateY(20px)" }, { opacity: 1, transform: "none" }],
            { duration: 560, delay, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" },
          );
        });
    }, { rootMargin: "0px 0px -56px 0px" });

    const wait = (card: HTMLElement) => {
      if (hasPlayed(card.dataset.reveal!) || waiting.has(card)) return;
      waiting.add(card);
      card.setAttribute("data-awaiting-reveal", "");
      visible.observe(card);
    };
    const scan = (node: HTMLElement) => {
      if (node.matches("[data-reveal]")) wait(node);
      node.querySelectorAll<HTMLElement>("[data-reveal]").forEach(wait);
    };
    scan(root);
    // Views and late results arrive after mount. Observers run before the next
    // paint, so a new card is never seen before it is hidden.
    const added = new MutationObserver(records => {
      for (const record of records) {
        record.addedNodes.forEach(node => { if (node instanceof HTMLElement) scan(node); });
      }
      for (const card of waiting) if (!card.isConnected) { waiting.delete(card); visible.unobserve(card); }
    });
    added.observe(root, { childList: true, subtree: true });

    return () => {
      added.disconnect();
      visible.disconnect();
      for (const card of waiting) card.removeAttribute("data-awaiting-reveal");
      played.clear();
    };
  }, [ref]);
}
