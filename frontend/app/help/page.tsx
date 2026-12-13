import Link from "next/link";
import Guide, { Definitions, link } from "../_components/Guide";

export const metadata = { title: "Help | GRNScope", description: "Prepare your files, run a sample analysis and interpret each GRNScope result." };

const views = [
  ["Network", "Which connections stand out?", "Select a gene to inspect its neighbors. An arrow indicates predicted activation, a bar indicates repression and a missing tip means the sign is unknown. Dashed links lack a known direction. Check filters before concluding an edge is absent."],
  ["Comparison", "Where do methods agree?", "Select a matrix cell to compare two methods. Jaccard overlap divides shared edges by all distinct edges in the two top lists. A score of 1 means identical sets. Adjacency ignores edge direction. Choose Direction to distinguish reversed pairs. UpSet bars count edges unique to each combination of methods."],
  ["Trajectory", "When does expression change?", "Choose a lineage and compare expression along pseudotime. The horizontal axis orders cells by estimated progression. Its units do not represent elapsed hours. Check the starting cluster before interpreting which trend comes first."],
  ["Benchmark", "How much of the reference is recovered?", "Precision measures the fraction of predictions in the reference. Recall measures the fraction of reference edges recovered. AUPRC summarizes their trade-off across thresholds. For AUPRC ratio and early precision ratio, 1 is the random baseline. Missing reference edges can lower measured precision."],
  ["Perturbation", "What shift does the model predict?", "This view requires a completed CellOracle run. Arrows show modeled displacements in the displayed embedding. Interpret them relative to the surrounding cell states. Experimental validation is still needed."],
];

const questions = [
  ["Why was my upload rejected?", "Check the first row for duplicate cell IDs and each row for the same number of numeric entries. Remove empty gene names, missing expression values and spreadsheet totals. Compare the file with the sample CSV."],
  ["How long will my project take?", "The archived demo ran Pearson in 7 seconds and GRNVBEM in about 20 hours. Larger matrices, more confidence runs and queue load can extend these times. Results appear as individual methods finish."],
  ["Why is a view unavailable?", "Trajectory needs uploaded or estimated pseudotime. Benchmark needs a reference network. Perturbation needs a successful CellOracle run. Open the analysis status to check for setup errors or unfinished methods."],
  ["Can I close the tab?", "Wait for the file upload to finish and copy the private link. Computation continues on the server. The link opens read-only access in a new browser session. Editing and deletion require the original session."],
  ["What if I lose the link?", "In the original session, open Projects, select the project and choose Private link. Once both the link and session are lost, a project ID alone cannot restore access."],
];

export default function HelpPage() {
  return <Guide title="User guide" intro="Run a sample analysis, prepare your own expression matrix and learn how to read each figure." chapters={[
    { id: "start", title: "Quick start", content: <>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-brand-line bg-brand-tint p-5">
        <div><h3 className="font-bold text-ink">Explore a completed analysis</h3><p className="mt-1 text-sm text-slate-600">2,000 simulated cells · 13 methods</p></div>
        <Link href="/projects/demo" className="grn-action grn-action-primary">Open demo <span aria-hidden="true">→</span></Link>
      </div>
      <ol className="space-y-3 pt-1">
        {[
          <>Open <Link href="/projects?create=1" className={link}>New project</Link> and choose <strong>Load sample data</strong> to try a smaller selection of methods.</>,
          <>For this example, keep <strong>Human</strong> and <strong>Log-normalized</strong> selected. Choose <strong>Start analysis</strong> and keep the tab open until the upload finishes.</>,
          <>Copy your private link. When results appear, select a gene in <strong>Network</strong> and compare its highest-ranked connections across methods.</>,
        ].map((step, index) => <li key={index} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-dense font-bold text-ink">{index + 1}</span><span>{step}</span></li>)}
      </ol>
    </> },
    { id: "sample", title: "Sample dataset", content: <>
      <p>The demo uses the <a className={link} href="https://murali-group.github.io/Beeline/running-beeline.html#input-datasets">BEELINE example dataset</a>. BoolODE simulated 2,000 cells from a model of human gonadal sex determination. This gives you a known network against which to compare the predictions.</p>
      <Definitions rows={[
        ["Expression matrix", "All 19 rows and 2,000 columns come from the example. The rows represent 18 genes and one model input, the urogenital ridge (UGR). All rows passed the 10% detection filter."],
        ["Pseudotime", <>GRNScope estimated two lineages using <a className={link} href="https://doi.org/10.1186/s12864-018-4772-0">Slingshot</a>. The sample download includes these estimates so you can reuse the same cell ordering.</>],
        ["Reference network", <>The BEELINE network contains 79 distinct directed pairs. Excluding three self-loops leaves 76 edges for the <Link href="/projects/demo?view=benchmark" className={link}>demo benchmark</Link>.</>],
      ]} />
      <p className="text-sm leading-6">The original model is described by <a className={link} href="https://doi.org/10.1186/s12976-015-0023-0">Ríos et al. (2015)</a>. For the simulation and benchmark, see <a className={link} href="https://doi.org/10.1038/s41592-019-0690-6">Pratapa et al. (2020)</a>.</p>
    </> },
    { id: "inputs", title: "Input files", content: <>
      <p>Start with one expression matrix, up to <strong>500 MB per file</strong>. Use unique gene and cell identifiers. Keep spelling and capitalization identical across files.</p>
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas px-4 py-2 text-dense"><strong>Expression CSV · sample excerpt</strong><a className={link} href="/samples/grnscope-sample-dataset.zip" download>Download sample ZIP ↓</a></div>
        <pre className="overflow-x-auto px-4 py-3 text-dense leading-6 text-ink">{`,E37_5_927,E42_7_69,E20_7_209
DMRT1,0.00239,0.02282,1.73510
FGF9,0.01885,0.03728,1.98033`}</pre>
      </div>
      <p>In CSV, put genes in rows and cell IDs across the top. Use finite numeric values. For AnnData (.h5ad), cells are observations and genes are variables. Select the matrix or layer that contains the intended values.</p>
      <h3 className="font-bold text-ink">Additional CSV files</h3>
      <Definitions rows={[
        ["Pseudotime", "One row per cell, then one numeric column per lineage. Use NA outside a lineage. You can also enable Slingshot estimation."],
        ["Reference network", "Use Gene1, Gene2 and optionally Type (+ or −) for regulator, target and sign. Used for benchmarking."],
        ["Cluster labels", "Use cell_id and cluster to group cells for CellOracle. A cluster needs at least 50 matched cells for a separate run."],
        ["TF list", "For an unlisted species, provide transcription factors in a gene_symbol column matching the matrix."],
        ["Gene ordering", "For uploaded trajectory filtering, put the gene name first, then its p_value and optional variance."],
      ]} />
    </> },
    { id: "preprocessing", title: "Preprocessing", content: <>
      <p><strong>Confirm the suggested matrix type.</strong> Raw counts undergo normalization and a log transform. Normalized values receive the log transform only. Log-normalized values pass through unchanged.</p>
      <p>The default detection filter keeps genes found in at least 10% of cells. A lower threshold can retain genes specific to small clusters. Additional filters select highly variable genes or genes associated with pseudotime. Check which genes remain before interpreting missing edges.</p>
    </> },
    { id: "algorithms", title: "Choosing algorithms", content: <>
      <p>For association without time ordering, start with <Link className={link} href="/algorithms/PEARSON">Pearson</Link>. For directed candidate regulators, inspect <Link className={link} href="/algorithms/GENIE3">GENIE3</Link>. Use trajectory methods only when the cell ordering is meaningful.</p>
      <p>Open the <Link href="/algorithms" className={link}>algorithm catalog</Link> for each method’s assumptions, parameter defaults, limitations and paper. Each confidence run resamples cells with replacement. Automatic mode stops when rankings stabilize or at 50 runs. Fixed mode uses the count you choose (2–50). Keep the same gene set and settings when comparing runs.</p>
    </> },
    { id: "results", title: "Reading results", content: <>
      <p><strong>Evidence</strong> averages the rank score for a regulator across repeated samples. The top rank for each target scores 1 and missing edges score 0. <strong>Confidence</strong> measures how often an edge reached the recovery threshold. For example, 8 recoveries in 10 runs give 0.8. Neither score establishes causality.</p>
      <div className="divide-y divide-slate-200">
        {views.map(([name, question, explanation]) => <section key={name} className="py-4 first:pt-1 last:pb-0">
          <h3 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-bold text-ink">{question}
            <Link href={`/projects/demo?view=${name.toLowerCase()}`} className={"text-dense " + link}>{name} ↗</Link>
          </h3>
          <p className="mt-1">{explanation}</p>
        </section>)}
      </div>
    </> },
    { id: "exploration", title: "Explore predictions", content: <>
      <p>These views use results already in your project. Select methods and an available cluster in the results controls. Changing the display does not rerun inference.</p>
      <div className="divide-y divide-slate-200">
        {[
          ["Gene explorer", "?panel=explorer", "Select a gene in Network, then open Gene explorer. Inspect its incoming and outgoing links, compare evidence by method and check expression. Choose Common regulators to paste up to 24 exact target names, or Shortest directed path to trace one route between two genes. Unresolved links are excluded from both searches."],
          ["Network architecture", "?panel=architecture", "Find densely connected communities, rank hubs and inspect directed motifs. Choose a community to focus the matrix and table. Rankings use the full selection, including links outside that community. Large graphs use up to 5,000 edges in network rank order. Adjust the filters to change this set."],
          ["Consensus robustness", "?view=comparison&panel=robustness", "In Comparison, select at least three directed methods other than CellOracle. Each column shows ranks after leaving one method out. An edge kept in every top list depends less on method selection. Check independent evidence before interpreting a stable prediction."],
          ["Regulatory activity", "?view=trajectory&panel=activity", "Open Trajectory, or Network when no pseudotime is available. Select a regulator with at least two directed targets. Within each cell, expression ranks range from 0 to 1 with ties averaged. The mean target rank describes relative expression, regardless of regulatory sign. Both prediction and scoring use the same matrix, so the score provides no independent validation."],
        ].map(([name, query, text]) => <section key={name} className="py-4">
          <h3 className="font-bold text-ink"><Link className={link} href={"/projects/demo" + query}>{name} ↗</Link></h3>
          <p className="mt-1">{text}</p>
        </section>)}
      </div>
      <p>Use each figure’s Export menu to save the current panel as SVG or high-resolution PNG and download its table as CSV. Expression and activity plots show up to 1,200 sampled cells. Choose All cells for the full table when the figure uses a sample. Trends use all matched cells in each lineage.</p>
    </> },
    { id: "downloads", title: "Downloads", content: <>
      <p>Choose <strong>Export project</strong> for a ZIP. Select original or prepared data, the JSON manifest with parameters and checksums, result tables and figures. Choose SVG for editable graphics or PNG for a raster image. Check the selected filters before exporting the current network.</p>
      <Definitions rows={[
        ["rank, source, target", "Position in the ranked table and the two genes. Check direction before interpreting source as a regulator."],
        ["evidence, raw_score", "Rank-based evidence and the method’s original score. Raw scales differ between methods."],
        ["confidence", "Recovery fraction. runs_recovered and bootstrap_runs give the numerator and denominator. evidence_ci_lower and evidence_ci_upper bound the evidence interval when available."],
        ["direction, sign", "Orientation and predicted effect. direction_confidence and sign_confidence describe support for each assignment."],
        ["support", "Number of contributing methods. supporting_methods lists their names."],
      ]} />
      <p>Save your files before the <Link className={link} href="/privacy#retention">30-day deletion date</Link>. Cite the <Link href="/about#cite" className={link}>software and methods</Link> when you publish.</p>
    </> },
    { id: "faq", title: "Troubleshooting", content: <div className="divide-y divide-slate-200">
      {questions.map(([question, answer]) => <details key={question} className="group py-3">
        <summary className="flex list-none items-center justify-between gap-3 font-semibold text-ink hover:text-brand">{question}<span aria-hidden="true" className="text-xl text-brand group-open:rotate-45">+</span></summary>
        <p className="pt-2">{answer}</p>
      </details>)}
    </div> },
  ]} />;
}
