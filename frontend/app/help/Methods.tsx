import Link from "next/link";
import { link } from "../_components/Guide";

type Method = [name: string, output: string, model: string, controls: string];

const unordered: Method[] = [
  ["Pearson", "Undirected · signed",
    "Start here for a linear baseline. For two gene profiles, subtract each gene’s mean, sum the products of the deviations and divide by the product of their Euclidean lengths. The correlation r ranges from −1 to 1. A negative r describes opposite trends. A common cell state can drive both profiles.",
    "No method-specific controls. Constant profiles have no defined correlation. Compare the strongest pairs with PPCOR."],
  ["PPCOR", "Undirected · signed",
    "Estimate the linear association left between two genes after accounting for the others. With an invertible correlation matrix, partial correlation is −Pᵢⱼ / √(Pᵢᵢ Pⱼⱼ), where P is its inverse. A weaker edge than in Pearson suggests that other measured genes explain some of the association.",
    "The pVal cutoff starts at 0.01. The 500-gene cap can fall further to keep fewer genes than cells during resampling. Compare identical gene sets when possible."],
  ["PIDC", "Undirected · unsigned",
    "Evaluate genes in triples. For each pair, the method examines how much information one gene uniquely provides about another in the context of a third. It aggregates this evidence across third genes and scores the pair relative to its background. A strong link can represent nonlinear dependence.",
    "maxGenes starts at 500. With G genes there are G(G−1)(G−2)/6 triples, so increasing the cap can greatly increase runtime."],
  ["GENIE3", "Directed · unsigned",
    "For each target, fit a random forest using other genes as predictors. The importance assigned to each predictor gives its edge weight. Compare the top incoming genes for the same target. Importance alone does not specify activation or repression.",
    "Defaults are 400 trees (nEstimators), seed 1 and maxFeatures = sqrt. The last setting samples roughly the square root of the predictor count at each split. More trees cost more time."],
  ["GRNBoost2", "Directed · unsigned",
    "Predict each target with a sequence of trees. Later trees correct earlier prediction errors. Read the predictor importances as a ranking, then compare it with GENIE3 to see whether the two tree models prioritize the same genes.",
    "The defaults use seed 1, learningRate 0.01, up to 5,000 rounds and maxFeatures 0.1. The latter samples 10% of candidate features. Early stopping can end the fit before the cap."],
  ["CellOracle", "Directed · signed · built-in prior",
    "Fit Bayesian ridge regression for each target using candidate TFs from the species-specific prior network. Coefficient signs describe the fitted relationship conditional on those candidates. Check whether the prior contains your genes before interpreting an absent edge.",
    "The registry sets maxCells to 30,000 per scope and pValueCutoff to 0.05 where p-values exist. Read the global and eligible cluster results separately. A completed run enables Perturbation."],
];

const ordered: Method[] = [
  ["LEAP", "Directed · unsigned",
    "Compare expression profiles at different offsets along cell order. A strong lagged correlation identifies a candidate pair whose profiles align after a shift. The ordering supplies direction in this implementation. GRNScope treats the result as unsigned.",
    "maxLag starts at 0.33. An offset is measured relative to the ordered observations. Its duration in hours is unknown."],
  ["SCODE", "Directed · signed",
    "Approximate expression dynamics with a low-dimensional linear system, dx/dt ≈ Ax. In this notation Aᵢⱼ describes the contribution of gene j to the modeled rate of change of gene i. Interpret its sign in the context of the fitted trajectory.",
    "z = 4 latent dimensions, nIter = 1,000 optimization iterations and nRep = 3 internal repetitions. The resulting network averages the repetitions within a run."],
  ["SINCERITIES", "Directed · signed",
    "Group ordered cells into windows and compare each gene’s expression distributions across successive windows. Ridge regression relates earlier changes to later ones. The reported sign adds an association estimate to the directed prediction.",
    "nBins starts at 10 and maxGenes at 500 before data-dependent limits. Sparse windows make estimates sensitive to which cells enter a run."],
  ["SCRIBE", "Directed · unsigned",
    "Restricted directed information measures how much a regulator’s history adds about a target after accounting for the target’s past. Compare predictions across repeated cell samples. A time ordering alone cannot rule out a common driver.",
    "Defaults are ucRDI, delay 5, lowerDetectionLimit 0, expressionFamily uninormal, log off and maxGenes 300. With ignorePT on, the wrapper uses the supplied ordering. Turning it off requests Monocle ordering."],
  ["SINGE", "Directed · unsigned",
    "Combine lagged prediction models across replicates. Temporal kernels smooth irregularly spaced observations and regularization limits the predictors retained. Inspect agreement across methods when an edge depends heavily on timing.",
    "Defaults are maxGenes 500, lambda 0.01, dT 15, num_lags 5 and kernel_width 0.5. Grid spacing times lag count must be below 100. The Gaussian family uses three internal replicates by default. Zero and sample removal probabilities both start at 0."],
  ["GRISLI", "Directed · unsigned",
    "Estimate expression velocities from ordered cells and infer a sparse linear network explaining those changes. Stability selection combines repeated fits. Interpret the resulting rank alongside the time coverage of the data.",
    "Defaults are maxGenes 500, L 10, R 1,000 resampling rounds and alphaMin 0 for the lower regularization bound. These internal rounds are separate from project confidence runs."],
  ["GRNVBEM", "Directed · signed",
    "Model successive states with a first-order autoregressive moving-average model. Variational Bayesian estimation infers directed coefficients while accounting for uncertainty in the fit. Check ordering and gene selection before comparing signs across methods.",
    "maxGenes starts at 500. Check the runtime in Dataset & methods. The archived sample took much longer with this method than with a correlation baseline."],
];

export default function Methods() {
  return <>
    <p>Use this directory to choose the kind of output you need. Follow a method name for its documentation, limitations, publication and implementation. The values below are registry defaults. The creation form can lower a gene cap for your data. The exported manifest records the project settings.</p>
    {[unordered, ordered].map((group, i) => <div key={i} className="space-y-5">
      <h3 className="text-lg font-bold text-ink">{i ? "Methods that require cell order" : "Methods that work without pseudotime"}</h3>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{group.map(([name]) =>
        <a key={name} href={"#method-" + name.toLowerCase()} className={link}>{name}</a>)}</div>
      {group.map(([name, output, model, controls]) =>
        <section data-topic="" className="scroll-mt-16 border-t border-slate-200 pt-4 md:scroll-mt-2" id={"method-" + name.toLowerCase()} key={name}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <h4 className="text-base font-semibold"><Link prefetch={false} className={link} href={"/algorithms/" + name.toUpperCase()}>{name}</Link></h4>
            <span className="text-dense font-medium text-slate-600">{output}</span>
          </div>
          <p>{model}</p>
          <p className="mt-2 text-sm leading-6 text-slate-600"><strong>Parameters. </strong>{controls}</p>
        </section>)}
    </div>)}
  </>;
}
