const CELL_SPREAD = 620;

// The cells light up from early to late, then the curve runs through them.
// The curve is revealed through a temporary mask, so its original stroke
// (including dashes) and exported geometry are unchanged.
export function playTrajectory(plot: Element, delay = 0): Animation[] {
  const fade = (element: Element, after: number) => element.animate(
    [{ opacity: 0 }, { opacity: 1 }],
    { duration: 300, delay: after, easing: "ease-out", fill: "backwards" },
  );
  const marks = (kind: string) => [...plot.querySelectorAll(`[data-plot-enter="${kind}"]`)];

  const cells = marks("cell");
  const curve = delay + (cells.length ? CELL_SPREAD * 0.8 : 0);
  const animations = cells.map((group, index) => fade(group, delay + CELL_SPREAD * index / cells.length));
  animations.push(...marks("start").map(element => fade(element, curve)));

  const mask = plot.querySelector("mask[data-ui]");
  const path = mask?.querySelector("path");
  const trace = plot.querySelector('[data-plot-enter="trace"]');
  if (mask && path && trace) {
    const maskImage = `url("#${mask.id}")`;
    const timing = { duration: 550, delay: curve, easing: "ease-in-out", fill: "backwards" as const };
    animations.push(
      trace.animate([{ maskImage }, { maskImage }], timing),
      path.animate([{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], timing),
    );
  }
  animations.push(...marks("end").map(element => fade(element, curve + 480)));
  return animations;
}
