import type { ResultsHubView } from "../_components/ResultsHubViewSelector";

/** Two separate demo projects: real cells from two conditions, and one
 * simulated dataset with a known network. */
export type DemoDataset = {
  id: string;
  label: string;
  /** What the data are, in a few words. */
  about: string;
  help: string;
  /** Views that only this dataset can show. */
  only: ResultsHubView[];
};

export const DEMO_DATASETS: DemoDataset[] = [
  {
    id: "demo", label: "Sex determination", about: "Simulated cells", help: "/help#sample",
    only: ["trajectory", "benchmark", "perturbation"],
  },
  {
    id: "demo-interferon", label: "Interferon response", about: "Blood cells from 8 people", help: "/help#group-sample",
    only: ["groups"],
  },
];

export const isDemoId = (id: string | undefined) => DEMO_DATASETS.some(dataset => dataset.id === id);

/** The other dataset, if this view opens there and not in the current one. */
export function demoDatasetFor(currentId: string, view: ResultsHubView): DemoDataset | null {
  if (!isDemoId(currentId)) return null;
  return DEMO_DATASETS.find(dataset => dataset.id !== currentId && dataset.only.includes(view)) ?? null;
}

/** Views the other dataset is there for, which this one leaves out. */
export function demoHiddenViews(currentId: string): ResultsHubView[] {
  if (!isDemoId(currentId)) return [];
  return DEMO_DATASETS.filter(dataset => dataset.id !== currentId).flatMap(dataset => dataset.only);
}

/** The address of a view that only this dataset has. */
export function demoHref(dataset: DemoDataset, view: ResultsHubView): string {
  return `/projects/${dataset.id}?view=${view === "groups" ? "differential" : view}`;
}
