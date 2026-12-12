import type { RefObject } from "react";

/** Track one-time visual states per project visit (kept lightweight with zero DOM observers). */
const played = new Set<string>();
export const hasPlayed = (key: string) => played.has(key);
export const markPlayed = (key: string) => { played.add(key); };

export function chartDelay(_chart: Element) {
  return 0;
}

/**
 * Intentionally a no-op: cards render immediately on tab switch and scroll
 * without hiding content behind IntersectionObserver/MutationObserver delays.
 */
export function useScrollReveal(_ref: RefObject<HTMLElement | null>) {
  // No DOM observation or artificial entrance delay.
}
