import { architecture, type Link } from "../_lib/regulatoryInsights";
export type Job = { kind: "architecture"; input: Link[] };
self.onmessage = ({ data }: MessageEvent<Job>) => {
  try {
    self.postMessage({ value: architecture(data.input) });
  } catch {
    self.postMessage({ error: "Unable to calculate results for these settings." });
  }
};
