import { architecture, robustness, type Rankings, type Link } from "../_lib/regulatoryInsights";
export type Job = { kind: "robustness"; input: Rankings } | { kind: "architecture"; input: Link[] };
self.onmessage = ({ data }: MessageEvent<Job>) => {
  try {
    self.postMessage({
      value: data.kind === "architecture" ? architecture(data.input) : robustness(data.input),
    });
  } catch {
    self.postMessage({ error: "Unable to calculate results for these settings." });
  }
};
