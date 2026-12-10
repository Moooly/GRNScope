// Reveal the ordered curve through a temporary mask so its original stroke
// (including dashes) and exported geometry are unchanged.
export function playTrajectory(plot: SVGElement): Animation[] {
  const mask = plot.querySelector("mask[data-ui]");
  const path = mask?.querySelector("path");
  const trace = plot.querySelector('[data-plot-enter="trace"]');
  if (!mask || !path || !trace) return [];

  const maskImage = `url("#${mask.id}")`;
  const timing = { duration: 550, easing: "ease-in-out" };
  return [
    trace.animate([{ maskImage }, { maskImage }], timing),
    path.animate([{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], timing),
  ];
}
