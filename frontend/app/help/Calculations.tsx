import { renderToString } from "katex";
import "katex/dist/katex.min.css";
import styles from "./tutorial.module.css";

const tex = String.raw;
type Calculation = [anchor: string, title: string, formula: string[] | string, interpretation: string];

function Explanation({ text }: { text: string }) {
  return <p>{text.split("$").map((part, i) => i % 2 === 0 ? part :
    <span key={i} dangerouslySetInnerHTML={{ __html: renderToString(part) }}/>)}</p>;
}

function Equation({ formula }: { formula: Calculation[2] }) {
  if (typeof formula === "string") return <p className={styles.legend}>{formula}</p>;
  // Only authored TeX is rendered here, at build time. Retain MathML for screen readers.
  return <div className={styles.formula}>
    {formula.map(source => <div key={source} dangerouslySetInnerHTML={{
      __html: renderToString(source, { displayMode: true, throwOnError: true, trust: false }),
    }}/>)}
  </div>;
}

const calculations = {
  preprocessing: [
    ["normalization", "Normalize a raw count", [tex`y = \ln\!\left(1 + \frac{10{,}000\,x}{S}\right)`],
      tex`For a cell with positive total S, x is the gene’s count. A count of 5 in a cell totaling 5,000 becomes $\ln(11) \approx 2.398$. Normalized input receives $\ln(1+x)$ only. Log-normalized input keeps its values.`],
    ["gene-stats", "Check detection and variance", [tex`\text{Minimum cells} = \left\lceil\frac{N \times \text{percentage}}{100}\right\rceil`, tex`\text{Variance} = \frac{1}{N}\sum_{i=1}^{N}(x_i-\bar{x})^2`],
      tex`Across N cells, $x_i$ is the expression in cell i and $\bar{x}$ is its mean across cells. Count cells with expression above zero and round the minimum up. For 101 cells at 10%, a gene needs 11 detections. The variance step orders retained genes by population variance across cells. The initial variable-gene limit is 500. A method may apply another cap.`],
    ["ordering-test", "Reconstruct the trajectory test", [tex`F = \frac{(\mathrm{SSE}_0-\mathrm{SSE}_1)/(r-1)}{\mathrm{SSE}_1/(n-r)}`],
      tex`For each lineage, fit expression against standardized pseudotime. With n finite cells and u distinct times, polynomial degree is $\min(3,u-1,n-2)$. A usable fit needs at least three cells and variation in time. $\mathrm{SSE}_0$ is squared error around the mean, $\mathrm{SSE}_1$ is residual squared error after fitting, and r is the design matrix rank. The upper tail of the F distribution gives the lineage p-value. Constant genes receive 1 and a perfect nonconstant fit receives 0.`],
    ["bonferroni", "Apply the two significance adjustments", [tex`p_{\text{gene}} = \min\!\left(1, L\min_{1\leq i\leq L} p_i\right)`, tex`\alpha_{\text{corrected}} = \frac{\alpha}{G}`],
      tex`Each $p_i$ is a lineage p-value. Automatic ordering first adjusts for the L usable lineages. For two lineages with p-values 0.003 and 0.07, the combined p is 0.006. Uploaded ordering supplies the gene p directly. With Bonferroni enabled, divide the chosen threshold α by the number of tested rows G. Keep matching genes at or below the cutoff. At $\alpha = 0.01$ and $G = 100$ the cutoff is 0.0001.`],
  ],
  results: [
    ["rank-score", "Convert rank to evidence", [tex`\text{Run score} = 1 - \frac{\text{rank}-1}{K-1}`],
      "Within one method, run and target, order K distinct retained candidates by absolute weight. Ties share their average rank. A sole candidate gets 1. A missing edge gets 0. Among five candidates, ranks 2 and 3 tied at 2.5 both get 0.625. Evidence is the sum of run scores divided by all completed runs."],
    ["confidence-score", "Count recoveries", [tex`\text{Confidence} = \frac{\#\{i:s_i \geq 1-f\}}{\text{completed runs}}`],
      tex`Here $s_i$ is the score in run i and f is the recovery fraction. Top 20% sets a score threshold of 0.80. Count qualifying runs, then divide by all completed runs. The minimum confidence filter is a second decision applied to that fraction. A missing value in an older result means the measurement is unavailable.`],
    ["intervals", "Read the exported evidence interval", [tex`\text{Lower bound} = Q(0.025)`, tex`\text{Upper bound} = Q(0.975)`],
      tex`Sort the run scores, including zeros for absence. For B runs interpolate at zero-based position $(B-1)p$ to obtain $Q(p)$. These are empirical quantiles of run evidence. The raw score averages native signed weights over observed runs. The within-target z-score subtracts the mean absolute weight and divides by its population standard deviation, using zero if there is no spread.`],
    ["orientation", "Separate direction from effect", [tex`\text{Direction confidence} = \frac{|F-R|}{F+R}`, tex`\text{Sign vote} = \sum_i \text{evidence}_i\,\text{sign}_i`],
      tex`Sum forward and reverse evidence from direction-aware methods as F and R. With $F=1$ and $R=0.2$, the forward direction wins with confidence 0.667. A tie has no preferred orientation. Direction coverage is the fraction of total evidence from direction-aware methods. For the effect, signed methods vote +1 or −1 and unsigned methods contribute 0. A zero net vote leaves the sign unresolved.`],
  ],
  network: [
    ["distributions", "Read the two distribution plots", [tex`\mathrm{IQR} = Q(0.75)-Q(0.25)`],
      "In Overview, the horizontal axis bins evidence or confidence and bar height counts edges. The median splits the observations in half. The interquartile range describes the middle half. Hover a bar to highlight its edges or select it to inspect rows. Read n before comparing plots because some edges may lack verified confidence."],
    ["circos", "Follow a chromosome ribbon in Circos", "Ribbon width shows the relationship count. Opacity encodes mean evidence.",
      "Select a chromosome sector or ribbon. The source chromosome determines color. Evidence bands break at 0.75 and 0.90. Dense networks use lighter ribbons. Diamonds identify TFs and track height represents outgoing connections. Sector width reflects activity rather than chromosome length. Unknown contains unmatched genes. Select Overview to return."],
  ],
  exploration: [
    ["gene-panels", "Connect the three Gene explorer panels", [tex`\text{Coverage} = \frac{\text{matched targets}}{\text{distinct requests}}`],
      "Read A for the neighborhood or route, B for method-specific evidence and C for evidence and verified recovery on 0–1 scales. A dash for recovery means unavailable. For target coverage, count each requested target name once. In Common regulators, three hits among four names give 75% coverage. Ties are ordered by mean evidence across hits. For Shortest directed path, the search follows directed edges breadth first and minimizes the number of hops. A stronger route can be longer."],
    ["degree", "Calculate degree and density", [tex`\text{Density} = \frac{2E}{N(N-1)}`],
      tex`Treat each connected pair once, ignoring direction and self-links. E is the number of these pairs and N the gene count. Three connections among four genes give $3/6=0.5$. Degree counts distinct neighbors. In-degree and out-degree use resolved incoming and outgoing links. A mutual pair contributes one neighbor and one link in each direction.`],
    ["centrality", "Distinguish a bridge from a hub", [tex`C_B(v) = \frac{1}{(N-1)(N-2)} \sum_{s\ne t;\ s,t\ne v}\frac{\sigma_{st}(v)}{\sigma_{st}}`],
      tex`For betweenness at gene v, $\sigma_{st}$ counts shortest paths from s to t and $\sigma_{st}(v)$ counts those through v. Skip unreachable pairs. Sum over ordered pairs of other genes in the undirected graph. Equal shortest routes split credit. Above 256 genes the calculation uses 256 seeded source genes and rescales the sum by $N/256$. A bridge between two groups can have high betweenness with only two neighbors.`],
    ["pagerank", "Read PageRank and community labels", [tex`p'_i = \frac{0.15 + 0.85\,D}{N} + 0.85\sum_{j\to i}\frac{p_j}{d_j}`],
      tex`For PageRank, D is the total score of genes without exits. Start each node at $1/N$. Each predecessor j divides its previous score $p_j$ among its $d_j$ outgoing neighbors. Unresolved links permit travel both ways. Scores of genes without exits are redistributed equally. Iteration ends when total absolute change falls below $10^{-10}$ or after 100 steps. Separately, community detection moves genes among neighboring groups to increase modularity on the undirected graph for up to 40 passes. Group numbers follow size.`],
    ["motifs", "Trace directed motifs in the matrix", [tex`\text{Mutual}\quad A \leftrightarrow B`, tex`\text{Feed-forward}\quad A \to B \to C,\; A \to C`, tex`\text{Feedback}\quad A \to B \to C \to A`],
      "Follow each directed link before counting a pattern. A mutual pair counts once and rotating the start of a three-cycle does not add another cycle. Motif count for a gene records its participation in the detected patterns. Community selection changes which rows you see."],
  ],
  comparison: [
    ["matrix", "Read a pairwise agreement matrix", [tex`J(A,B) = \frac{|A\cap B|}{|A\cup B|}`],
      "The Jaccard index divides the number of shared edges by the number of distinct edges across lists A and B. Within a method, take unique edges in saved rank order with confidence breaking rank ties. The identity mode determines which duplicates collapse. Read across a row to compare one method against the others. Darker blue means more agreement on the current scale. The row mean excludes the diagonal. Clustered order uses average linkage with distance 1 − similarity. A–Z keeps a fixed alphabetical order."],
    ["rbo", "Weight early matches more heavily", [tex`\mathrm{RBO} = 0.1\sum_{k=1}^{D}0.9^{k-1} A(k) + 0.9^D A(D)`],
      tex`This is rank-biased overlap (RBO). Let D be the longer list length. At each depth k from 1 to D, divide the number shared in the first k positions by k to obtain $A(k)$. Add the geometric contributions and the final remainder using the overlap at depth D. A missing early edge affects more prefixes.`],
    ["rho", "Calculate Spearman rank correlation", [tex`\rho = \frac{\sum_i (x_i-\bar{x})(y_i-\bar{y})}{\sqrt{\sum_i (x_i-\bar{x})^2\sum_i(y_i-\bar{y})^2}}`],
      tex`For method agreement, use the union of the edge lists. Assign an absent edge rank $D+1$. The x and y values are each edge’s two ranks and the bars indicate averages. A result near zero indicates little monotonic agreement. The comparison function returns 0 for an empty union, 1 for a single identity and 0 for a zero denominator with multiple identities.`],
    ["intersection", "Switch from a pair to all methods", [tex`\text{Share} = \frac{\text{exact matches}}{\text{distinct edges}}\times 100\%`],
      "An exact match is an edge shared by exactly the indicated methods. Two or three methods produce a Venn diagram. Four or more produce an UpSet plot. Read the filled marks below a vertical bar to identify its methods. Side bars summarize whole sets. An edge shared by A, B and C counts once in the three-way intersection. Pairwise A–B overlap also includes it. Select a region or bar and export the intersection data."],
    ["regulator-rank", "Read the Key regulators heatmap", [tex`\text{Regulator score} = \operatorname{median}_m\!\left(\text{rank}_m\right)`],
      "The median runs across methods m. Count outgoing links in each method’s top list. For undirected methods count both endpoints. Equal counts share rank, for example 1, 1, 3. A missing gene gets one more than that method’s worst assigned rank for the median. Select a row to compare individual ranks, target counts, best rank and number of methods reporting the gene."],
    ["repeat", "Separate stability from automatic stopping", [tex`\text{Maximum pairs} = \binom{B}{2} = \frac{B(B-1)}{2}`],
      "With B runs, compute one correlation per run pair. Use the union of directed edges, giving missing scores zero before ranking. Exclude undefined correlations. Each dot represents a pair. The box spans quartiles 1 and 3, its line marks the median and whiskers reach the furthest observations within 1.5 IQR of the box. Automatic stopping instead compares successive cumulative confidence rankings. A failed check resets the streak."],
    ["omission", "Calculate leave-one-method-out retention", [tex`\text{Retention at } K = \frac{|T_K\cap T'_K|}{K}`],
      tex`Compare the original top K set $T_K$ to the top K set $T'_K$ after omitting one method. Rank distinct non-self directed pairs by absolute raw score. Across N observed genes there are $P=N(N-1)$ potential pairs. A method reporting m nonzero scores assigns unreported pairs the midpoint $(m+1+P)/2$. Average the ranks, omit one method and rank again. Pairs unique to the omitted method drop out. The heatmap tracks up to 200 baseline edges. A stable edge stays within the cutoff for every omission. If 4 of 20 drop out, retention is 80%.`],
  ],
  trajectory: [
    ["trajectory-path", "Distinguish estimated and uploaded paths", [tex`\tilde{x}_i = \frac{x_{i-1}+2x_i+x_{i+1}}{4}`],
      "Apply the smoother to each coordinate x at interior bin i. A solid Slingshot curve comes from the stored fit. Its open circle marks the early end. For a dashed summary, cells ordered by pseudotime are grouped into up to 24 equal-count bins. The path connects smoothed bin centers. Check the density strip before interpreting bends in sparsely sampled regions."],
    ["trend", "Reconstruct a timeline row", [tex`\text{Relative trend} = \frac{\hat{y}-\hat{y}_{\min}}{\hat{y}_{\max}-\hat{y}_{\min}}`],
      tex`Here $\hat{y}$ is fitted expression. Average expression at each distinct time and weight by cell count. At eight or more distinct times, fit a weighted cubic B-spline with knots at the one-third and two-thirds quantiles. Five to seven times use a cubic smoothing spline. Smaller sets or failed fits use linear interpolation. Evaluate at 100 evenly spaced times and clip to observed expression. The minimum and maximum span all fitted lineages for that gene. A flat row receives zero.`],
    ["onset", "Test whether the timing supports an arrow", [tex`\text{Threshold} = y_{\min} + \tfrac12(y_{\max}-y_{\min})`, tex`\text{Lag} = t_{\text{target}}-t_{\text{regulator}}`],
      "For each gene, t denotes its onset time at the midpoint of the expression range. Select a target, then a regulator to trace a two-step chain. The timing panel takes each directed method’s top 100 links, ordering by method support then average rank. Nearly flat profiles are omitted. For onsets at 0.2 and 0.6 the lag is +0.4. Here a dashed arrow indicates later regulator onset. In the network graph dashes indicate unresolved direction."],
    ["elastic-net", "Interpret the Elastic Net coefficient β", [tex`\mathcal{L} = \frac{\mathrm{MSE}}{2} + \alpha\left(\frac{1}{2}\sum_j|\beta_j|+\frac{1}{4}\sum_j\beta_j^2\right)`],
      "The loss uses the mean squared residual (MSE) and a penalty on coefficients indexed by regulator j. Regress one target jointly on its available candidate regulators in the selected scope. Predictors and target are standardized within each training fold. Three shuffled folds compare 12 logarithmically spaced α values from 0.001 to 1 by mean squared error. A β of 0.3 represents a fitted increase of 0.3 target standard deviations per predictor standard deviation with the others held fixed. A zero can reflect shrinkage or a constant target. A blank means a fit was unavailable. Inspect elastic_net_reason for missing genes, fewer than six finite cells or convergence problems."],
    ["activity-score", "Calculate a cell’s target score", [tex`r_i = \frac{\text{average rank}_i - 1}{G-1}`, tex`\text{Activity} = \frac{1}{|T|}\sum_{i\in T}r_i`],
      tex`Average the scaled ranks of genes in target set T. In Regulatory activity, select a regulator and review Target set and average ranks. Rank all G genes within each cell from low to high, averaging ties including zeros. Two targets ranked 3 and 5 among five genes give $(0.5+1)/2=0.75$. The score ignores regulatory sign. A high value describes relative target expression, even if the regulator’s own expression is low.`],
    ["activity-figure", "Compare cells, lineages and targets", [tex`\text{Bin mean} = \frac{\sum_{i\in B} x_i}{|B|}`],
      tex`B contains the matched cells in a time interval and $x_i$ is the value for cell i. Read the histogram for spread and the PCA map for nearby expression profiles. The map uses up to 200 variable genes standardized across plotted cells. Axis percentages measure explained variance. Each lineage is divided into 24 equal-width time intervals. Dots give means and bars span the middle half of cell values. Empty bins stay blank. In the target heatmap each row tracks one target’s mean rank per bin. The side bar summarizes that target across cells.`],
  ],
  benchmark: [
    ["universe", "Define the reference and random baseline", [tex`P = G(G-1)`, tex`\pi = \frac{K}{P}`],
      tex`The prevalence π gives the random precision baseline. Match the reference to analyzed genes, drop self-loops and count K distinct directed pairs. Use the G genes present in these pairs. P counts all possible directed non-self pairs. Keep the strongest absolute raw score per directed pair within this set. With five genes and four reference edges, $P=20$ and chance precision is 0.20.`],
    ["pr-roc", "Calculate precision, recall and false-positive rate", [tex`\text{Precision} = \frac{\mathrm{TP}}{\mathrm{TP} + \mathrm{FP}}`, tex`\text{Recall} = \frac{\mathrm{TP}}{K}`, tex`\mathrm{FPR} = \frac{\mathrm{FP}}{P-K}`],
      "A prediction matching a directed reference pair is a true positive (TP). Other selected pairs are false positives (FP) for this evaluation. For three hits among five predictions against four positives and sixteen negatives, precision is 0.60, recall is 0.75 and FPR is 0.125. Plot (0.75, 0.60) on PR and (0.125, 0.75) on ROC. The true-positive rate equals recall."],
    ["area", "Integrate both curves", [tex`\text{Area} = \sum_i \frac{(x_{i+1}-x_i)(y_i+y_{i+1})}{2}`, tex`\text{AUPRC ratio} = \frac{\mathrm{AUPRC}}{\pi}`],
      "Start PR at (0, 1) and ROC at (0, 0). Lower the absolute score threshold, adding ties together. Include leftover candidates at the endpoint. Sum trapezoids before sampling display points. AUPRC measures precision over recall and AUROC measures recall over FPR. With no nonzero predictions the reference baselines are π and 0.5. In the small multiples the highlighted curve is black, consensus blue and the comparison curves grey."],
    ["early", "Evaluate the beginning of a ranked list", [tex`\mathrm{EP} = \frac{\text{hits in selected list}}{\text{list size}}`, tex`\mathrm{EPR} = \frac{\mathrm{EP}}{\pi}`],
      tex`Early precision (EP) counts the fraction of hits. Select the top K nonzero scores, including every tie at the boundary, or all nonzero scores when fewer exist. An empty selection scores zero. For $\mathrm{EP}=0.60$ and $\pi=0.20$, $\mathrm{EPR}=3$. Activation and inhibition columns use the matching reference subset, remove opposite-labeled reference pairs from predictions and use the subset’s prevalence. The predicted sign itself is not tested.`],
    ["benchmark-rank", "Read the summary and consensus row", [tex`\bar{r} = \frac{r_{\text{AUPRC ratio}} + r_{\text{EPR}} + r_{\text{AUROC}}}{3}`],
      tex`The mean rank averages the three metric ranks. Lower mean ranks are better. Larger, darker circles show higher metric values. Grey marks performance at or below baseline. To compute Consensus, rank each method’s nonzero directed predictions. Give missing pairs midpoint rank $(m+1+P)/2$ for m scored pairs. The combined weight is $P+1$ minus the mean rank. Network uses mean evidence instead. Compare these outputs only after checking their different candidate sets.`],
    ["uncertainty", "Read the range beside each method", "The square marks the median bootstrap AUPRC ratio. Whiskers span the observed minimum and maximum.",
      "Each readable saved run is evaluated against the same reference. An asterisk flags unavailable runs. Check the count before comparing spreads. The whiskers describe the observed range, not a confidence interval. The aggregated Consensus row has no bootstrap range. Compare stability with accuracy separately because a method can reproduce the same errors."],
    ["path-bars", "Read motif ratios and reference paths", [tex`\text{Motif ratio} = \frac{\text{predicted count}}{\text{reference count}}`, tex`\text{Segment share} = \frac{\text{category count}}{\text{selected predictions}}`],
      "A motif ratio of 1.4 indicates 40% more occurrences, with no guarantee the genes match. A zero denominator prevents a ratio. Each path bar totals 100%. Black represents exact matches. For other predictions follow the shortest directed reference route of two, three or at least four steps, or no route. The exported CSV separates four, five and longer routes. Hover a segment for counts."],
  ],
  perturbation: [
    ["shift", "Compare displacement magnitudes", [tex`\text{Mean shift} = \frac{1}{n}\sum_{i=1}^n \sqrt{\Delta x_i^2+\Delta y_i^2}`, tex`\text{Ratio} = \frac{\text{predicted mean}}{\text{randomized mean}}`],
      "Average over n cells. In Cell-state shift, use synchronized zoom and pin an arrow to compare the same region. A vector (3, 4) has length 5. Compute each length before averaging, since opposing shifts can cancel in a mean vector. A ratio of 1 indicates equal mean magnitudes. The ratio alone gives no information about direction or significance."],
    ["alignment", "Read the development impact map", [tex`a_i = v_{x,i}\,g_{x,i} + v_{y,i}\,g_{y,i}`, tex`\mathrm{PS} = \frac{1}{n}\sum_{i=1}^{n}a_i`],
      "The perturbation score (PS) averages local alignment over n supported grid points. At each supported grid point, v is predicted movement and g is natural development flow. Positive values align and negative values oppose. Zero can reflect perpendicular vectors or little movement. Use Overlay to see v on the color map. The symmetric color scale clips at the 98th percentile of absolute local scores. The underlying PS uses the unclipped values."],
    ["shift-test", "Check the score p-value and out-of-range diagnostics", [tex`\text{Affected} = \frac{\text{out-of-range cells}}{\text{evaluated cells}}\times 100\%`],
      "The directional paired Wilcoxon test compares matched scores against the randomized reference. It ranks absolute paired differences and uses their signs to evaluate a directional shift. Read the p-value alongside PS and the number of supported locations. Inspect Out-of-range genes for extrapolation. Export Affected genes, Cell shifts, Cluster effects and available OOD diagnostics to retain the values behind the display."],
  ],
} satisfies Record<string, Calculation[]>;

export function Calculations({ chapter }: { chapter: keyof typeof calculations }) {
  return <div className="space-y-6">
    {calculations[chapter].map(([id, title, formula, text]) =>
      <section data-topic="" data-keywords={index.filter(([, anchor]) => anchor === id).map(([label]) => label).join(" ")} id={id} key={id} className="scroll-mt-16 space-y-2 md:scroll-mt-3">
        <h3 className="text-lg font-semibold leading-7 tracking-tight text-ink">
          <a href={"#" + id} className="hover:text-brand hover:underline">{title}</a>
        </h3>
        <Equation formula={formula}/>
        <Explanation text={text}/>
      </section>)}
  </div>;
}

const index = [
  ["Activity", "activity-score"], ["AUPRC & AUROC", "area"], ["Betweenness", "centrality"],
  ["Bonferroni correction", "bonferroni"], ["Bootstrap range", "uncertainty"], ["Circos ribbons", "circos"],
  ["Confidence", "confidence-score"], ["Consensus · benchmark", "benchmark-rank"], ["Consensus · network", "consensus"],
  ["Degree & density", "degree"], ["Detection", "gene-stats"], ["Direction confidence", "orientation"],
  ["Early precision & EPR", "early"], ["Elastic Net β", "elastic-net"], ["Evidence", "rank-score"],
  ["Evidence interval", "intervals"], ["F-test", "ordering-test"], ["FPR", "pr-roc"],
  ["IQR & median", "distributions"], ["Jaccard", "matrix"], ["Lag & onset", "onset"],
  ["Mean shift", "shift"], ["Motifs", "motifs"], ["Normalization", "normalization"],
  ["OOD", "shift-test"], ["PageRank", "pagerank"], ["Path length", "path-bars"],
  ["PCA", "activity-figure"], ["Perturbation score", "alignment"], ["Precision & recall", "pr-roc"],
  ["Prevalence", "universe"], ["Pseudotime", "trajectory-path"], ["Raw score", "intervals"],
  ["Regulator ranks", "regulator-rank"], ["Retention", "omission"], ["Runtime", "runtime"], ["Sign confidence & coverage", "direction"],
  ["Spearman ρ", "rho"], ["Stability", "repeat"], ["Support", "results"],
  ["Target coverage", "gene-panels"], ["Timeline scaling", "trend"], ["Top-rank (RBO)", "rbo"],
  ["UpSet & Venn", "intersection"], ["Variance", "gene-stats"], ["Wilcoxon test", "shift-test"], ["Z-score", "intervals"],
];

export function ReferenceIndex() {
  return <>
    <p>Select a measure to return to its calculation and figure. For model settings, use the <a className="font-semibold text-brand underline" href="#methods">algorithm directory</a>.</p>
    <ul className="columns-1 gap-8 text-sm sm:columns-2">
      {index.map(([label, id]) => <li key={label} className="break-inside-avoid border-b border-slate-100">
        <a href={"#" + id} className="block py-2 font-medium text-brand hover:underline">{label}</a>
      </li>)}
    </ul>
  </>;
}
