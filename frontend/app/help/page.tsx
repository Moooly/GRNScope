import Link from "next/link";
import type { ReactNode } from "react";
import { Definitions, link } from "../_components/Guide";
import { NETWORK_THEME as palette } from "../projects/[projectId]/_components/network/theme";
import Tutorial from "./Tutorial";
import styles from "./tutorial.module.css";
import Methods from "./Methods";
import { AgreementExample, CurveExample, RecoveryExample } from "./WorkedExamples";
import { Calculations, ReferenceIndex } from "./Calculations";
import { Contact } from "./GuideSearch";

export const metadata = {
  title: "Help | GRNScope",
  description: "Try the demo, prepare single-cell expression files, run an analysis, interpret predictions and troubleshoot GRNScope.",
};

type Lesson = [id: string, title: string, content: ReactNode, keywords?: string];

function Lessons({ rows }: { rows: Lesson[] }) {
  return <div className="space-y-7">
    {rows.map(([id, title, content, keywords]) =>
      <section key={id} data-topic="" id={id} data-keywords={keywords}
        className="scroll-mt-16 space-y-2 [overflow-wrap:anywhere] md:scroll-mt-3">
        <h3 className="text-lg font-semibold leading-7 tracking-tight text-ink">
          <a href={"#" + id} className="hover:text-brand hover:underline">{title}</a>
        </h3>
        {typeof content === "string" ? <p>{content}</p> : content}
      </section>)}
  </div>;
}

function Example({ children, file }: { children: string; file?: string }) {
  return <div className="overflow-hidden rounded-xl border border-slate-200">
    <pre className="overflow-x-auto bg-canvas p-4 text-dense leading-6 text-ink">{children}</pre>
    {file && <a href={"/samples/sample_" + file + ".csv"} download className="block px-4 py-2 text-sm font-semibold text-brand hover:underline">Download full sample CSV ↓</a>}
  </div>;
}

function Demo({ query, data = "demo", children }: { query: string; data?: "demo" | "demo-interferon"; children: ReactNode }) {
  return <Link target="_blank" rel="noopener" href={`/projects/${data}?${query}`} prefetch={false} className={link}>{children} ↗</Link>;
}

function NetworkKey() {
  return <figure className="rounded-xl border border-slate-200 p-4">
    <figcaption className="mb-4 text-sm font-semibold text-ink">Reading a connection</figcaption>
    <div className="grid grid-cols-2 gap-4 text-center text-dense sm:grid-cols-4">
      {["Activation", "Repression", "Sign unknown", "Direction unknown"].map((label, i) =>
        <div key={label}>
          <svg aria-hidden="true" viewBox="0 0 120 32" className="mx-auto mb-1 w-full max-w-32">
            <circle cx="14" cy="16" r="11" fill={palette.tf}/>
            <circle cx="106" cy="16" r="11" fill={palette.node}/>
            <path d="M28 16H91" stroke={palette.linkMuted} strokeWidth="2"/>
            <path d="M28 16H91" stroke={palette.unknown} strokeWidth="2" strokeDasharray={i === 3 ? "5 4" : undefined}/>
            {i === 0 && <path d="M81 10L93 16L81 22Z" fill={palette.activates}/>}
            {i === 1 && <path d="M90 8V24" stroke={palette.represses} strokeWidth="3"/>}
          </svg>
          {label}
        </div>)}
    </div>
    <p className="mt-4 border-t border-slate-100 pt-3 text-sm leading-6">Blue marks a transcription factor (TF). Gold marks another gene. An arrow indicates predicted activation, a bar indicates repression and a plain line has no sign. Dashes mean the direction is unresolved, even when a tip shows the sign.</p>
  </figure>;
}

export default function HelpPage() {
  return <Tutorial chapters={[
    { id: "start", title: "First walkthrough", content: <>
      <p>Open the public demo alongside this guide. You can explore the completed analysis without an account or upload. Leave the default filters in place as you follow these steps.</p>
      <ol className={styles.steps}>
        <li><h3>Find a gene</h3>
          <p>In <strong>Network → Graph</strong>, open <strong>Genes</strong> and search for <strong>SOX9</strong>. Select its row to see the genes it may regulate and those that may regulate it.</p>
        </li>
        <li><h3>Inspect a prediction</h3>
          <p>Under <strong>Edges</strong>, select the SOX9 and DMRT1 pair. Record the direction, evidence, confidence and supporting methods. Open <strong>Filters</strong> and raise Evidence just above the pair’s score. The pair disappears even though its score stays the same. Restore the original threshold.</p>
        </li>
        <li><h3>Compare the methods</h3>
          <p>Open <strong>Comparison</strong> and select a square off the diagonal. Inspect the two methods, then open <strong>Benchmark</strong> to see how well each recovers the known network.</p>
        </li>
      </ol>
      <aside className={styles.checkpoint}><strong>Checkpoint</strong> In the archived demo with 13 methods and minimum evidence of 55%, the graph shows 29 edges. SOX9 and DMRT1 have evidence near 0.706. A 75% minimum hides that pair. If your counts differ, check method selection and filters before comparing results.</aside>
      <Lessons rows={[
        ["basics", "From expression to a network", "Each cell is one observation. Expression measures how much of each gene’s RNA was observed. In a gene regulatory network (GRN), genes are nodes and their predicted relationships are edges. A directed edge runs from a possible regulator to its target. A TF is a protein that helps control gene transcription. The graph labels it by its gene name."],
        ["first-run", "Create your first project", <ol key="steps" className="list-decimal space-y-2 pl-5">
          <li>Remove identifying details from names, files and cell labels. Keep a local copy. Read the <Link href="/privacy" className={link}>data policy</Link> before uploading.</li>
          <li>Open <strong>Projects → New project</strong>. Choose your matrix. Wait for inspection, then check the dimensions, species, matrix scale and pseudotime choice next to the filename.</li>
          <li>Check <strong>Analysis name</strong>. Open <strong>More options</strong> only if you need extra files, gene filters, different algorithms or run settings.</li>
          <li>Select <strong>Start analysis</strong>. Keep the tab open until uploading finishes. Copy the private link and note the deletion date.</li>
          <li>Check <strong>Dataset &amp; methods</strong> for progress. Explore completed results and <a className={link} href="#downloads">export your files</a>.</li>
        </ol>, "create submit upload workflow"],
        ["which-view", "Navigate the result views", <Definitions key="views" rows={[
          ["Upstream genes", <Demo key="panel=explorer" query="panel=explorer">Network → Gene explorer</Demo>],
          ["Network hubs", <Demo key="panel=architecture" query="panel=architecture">Network → Architecture</Demo>],
          ["Method overlap", <Demo key="view=comparison" query="view=comparison">Comparison → Agreement</Demo>],
          ["Method sensitivity", <Demo key="view=comparison&panel=robustness" query="view=comparison&panel=robustness">Comparison → Robustness</Demo>],
          ["Two conditions", <Demo key="view=differential" data="demo-interferon" query="view=differential">Differential</Demo>],
          ["Gene timing", <Demo key="view=trajectory" query="view=trajectory">Trajectory → Expression</Demo>],
          ["Target activity", <Demo key="view=trajectory&panel=activity" query="view=trajectory&panel=activity">Trajectory → Regulatory activity</Demo>],
          ["Reference accuracy", <Demo key="view=benchmark" query="view=benchmark">Benchmark</Demo>],
          ["Modeled shifts", <Demo key="view=perturbation" query="view=perturbation">Perturbation</Demo>],
        ]}/>],
      ]}/>
    </> },
    { id: "sample", title: "Run the sample", content: <>
      <p>For your own analysis, use an expression CSV or AnnData file. For practice, start with the sample. In <Link href="/projects?create=1" className={link}>New project</Link>, choose <strong>Load sample data</strong>. Check Human and Log-normalized, then select <strong>Start analysis</strong>. The sample loads a smaller set of methods and reuses estimated pseudotime. Resampling can change the rankings on each run.</p>
      <p>Once the project opens, select <strong>Dataset &amp; methods → Filtering details</strong>. Check that the cell count matches the number of expression columns and that all 19 rows were retained. Confirm the reference and two pseudotime columns in the sample files below. A method count smaller than 13 is expected for the sample loader.</p>
      <a className={link} href="/samples/grnscope-sample-dataset.zip" download>Download the three sample files and README ↓</a>
      <p>There are two demos. <Link href="/projects/demo" className={link}>Sex determination</Link> has one dataset and shows Trajectory, Benchmark and Perturbation. It is the sample described here. <Link href="/projects/demo-interferon" className={link}>Interferon response</Link> has two datasets, Control and Interferon, and shows the <a className={link} href="#group-sample">difference between them</a>.</p>
      <p>It uses the <a className={link} href="https://murali-group.github.io/Beeline/running-beeline.html#input-datasets">BEELINE example dataset</a>. BoolODE generated these expression profiles from a model of human gonadal sex determination. This gives you a known network against which to compare the predictions.</p>
      <Definitions rows={[
        ["Expression matrix", "Each column represents a cell. The rows represent 18 genes and one model input, the urogenital ridge (UGR). All rows passed the 10% detection filter."],
        ["Pseudotime", <>GRNScope estimated two lineages using <a className={link} href="https://doi.org/10.1186/s12864-018-4772-0">Slingshot</a>. The sample download includes these estimates so you can reuse the same cell ordering.</>],
        ["Reference network", <>The BEELINE network contains 79 distinct directed pairs. Excluding three self-loops leaves 76 edges for the <Link href="/projects/demo?view=benchmark" className={link}>demo benchmark</Link>.</>],
      ]} />
      <p className="text-sm leading-6">The original model is described by <a className={link} href="https://doi.org/10.1186/s12976-015-0023-0">Ríos et al. (2015)</a>. For the simulation and benchmark, see <a className={link} href="https://doi.org/10.1038/s41592-019-0690-6">Pratapa et al. (2020)</a>.</p>
    </> },
    { id: "inputs", title: "Prepare your data", content: <>
      <p>Start with one expression matrix, up to <strong>500 MB per file</strong>. Unzip the sample first if you upload it manually. Keep identifiers unique and use identical spelling and capitalization across files.</p>
      <h3 className="font-bold text-ink">Expression CSV · genes down, cells across</h3>
      <Example file="expression_matrix">{`,E37_5_927,E42_7_69,E20_7_209
DMRT1,0.00239,0.02282,1.73510
FGF9,0.01885,0.03728,1.98033`}</Example>
      <figure className="rounded-xl border border-slate-200 p-4">
        <figcaption className="mb-3 text-sm font-semibold text-ink">The same values in a spreadsheet</figcaption>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-dense tabular-nums [&_td]:px-2 [&_th]:px-2 [&_th]:py-1.5">
            <thead className="bg-brand-soft text-brand-strong">
              <tr><td aria-label="Blank corner" className="bg-white"/>{["E37_5_927", "E42_7_69", "E20_7_209"].map(cell => <th key={cell} scope="col">{cell}</th>)}</tr>
            </thead>
            <tbody>
              {[["DMRT1", "0.00239", "0.02282", "1.73510"], ["FGF9", "0.01885", "0.03728", "1.98033"]].map(([gene, ...values]) =>
                <tr key={gene} className="border-b border-slate-100"><th scope="row" className="bg-amber-50 text-left text-amber-900">{gene}</th>{values.map(value => <td key={value}>{value}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm leading-6">Read across the first gene row. DMRT1 has an expression value of 0.02282 in the second cell, E42_7_69.</p>
      </figure>
      <p>The leading comma leaves the top-left cell empty. Each remaining column has one cell ID. Each gene row has one finite number per cell. The excerpt rounds the original values. Use zero only for a measured zero.</p>
      <Lessons rows={[
        ["anndata", "Select an AnnData matrix or layer", "AnnData stores cells as observations and genes as variables. Wait for inspection, then use Matrix source to choose among the available matrices. Check which values your analysis pipeline stored in X, raw or a layer. A name like raw alone does not guarantee raw counts. Verify the scale and dimensions after switching.", "scanpy h5ad"],
        ["time-file", "Supply pseudotime or use Slingshot", <>
          <p>Use the Pseudotime control beside the matrix to choose <strong>Upload pseudotime CSV</strong>. Alternatively, leave Slingshot selected to estimate an ordering when analysis starts. A lineage is one path through changing cell states.</p>
          <Example file="pseudotime">{`,PseudoTime1,PseudoTime2
E37_5_927,NA,12.71945018
E42_7_69,NA,12.82851573`}</Example>
          <p>Include each cell ID exactly once. Give each lineage a distinct header and at least one numeric value in the full file. NA or blank marks a cell outside that lineage. A single column of numbers is also accepted in exact matrix cell order, with one finite value per cell.</p>
        </>],
        ["reference-file", "Add a ground-truth network for benchmarking", <>
          <p>Under <strong>More options → Optional biological inputs</strong>, add a Ground-truth network. Each row identifies a known regulator and target. The optional Type column records the sign as + or -.</p>
          <Example file="ground_truth_network">{`Gene1,Gene2,Type
SOX9,AMH,+
GATA4,AMH,+`}</Example>
          <p>Use the same gene identifiers as your matrix. Confirm that both ends of reference pairs survive gene selection. A reference for evaluating accuracy and a CellOracle prior for inference serve different purposes.</p>
        </>, "gold standard reference edges"],
        ["clusters", "Match cluster labels to cells", <>
          <p>Open <strong>Optional biological inputs → CellOracle inputs → Cell grouping</strong>. Match every matrix cell exactly once to a group. Omit labels for a global CellOracle network.</p>
          <Example>{`cell_id,cluster
E37_5_927,Group_A
E42_7_69,Group_B`}</Example>
          <p>Each separate cluster needs at least 50 matched cells. Smaller groups are skipped. Check the result scope before comparing tables.</p>
        </>],
        ["cell-labels", "Label two groups of cells", <>
          <p>Open <strong>More options → Differential network analysis</strong>. If each group has its own file, see <a className={link} href="#group-files">Add one file per group</a>. For an AnnData file, choose the column that names the groups. For a CSV matrix, add a labels file with one row per cell. Column names are up to you.</p>
          <Example>{`cell_id,group,donor,cell_type
AAACCTG-1,healthy,donor_1,T cell
AAAGATG-1,disease,donor_3,T cell`}</Example>
          <p>Cell IDs must match the matrix. Donor and cell type are optional. Each group needs at least 50 cells. To test which regulators change, name the donor of each cell and include at least 3 donors per group. See <a className={link} href="#groups">Differential network analysis</a> for the results.</p>
        </>, "condition disease control case treatment donor patient sample metadata"],
        ["group-files", "Add one file per group", <>
          <p>Upload the first group as the expression matrix. Then open <strong>More options → Differential network analysis</strong> and add the matrix of the second group. GRNScope suggests group names and an analysis name from the file names, and you can change them. It keeps the genes found in both files and combines the cells.</p>
          <p>Prepare both files the same way: the same gene names, genome version and normalization. Use CSV for both or AnnData for both. Raw counts in one file and normalized values in the other are refused, but smaller processing differences are not noticed and can look like biology.</p>
          <p>To test which regulators change, name the donors. AnnData files can share a donor column. For CSV files, add one labels file that covers both groups:</p>
          <Example>{`cell_id,donor
AAACCTG-1,donor_1
AAAGATG-1,donor_3`}</Example>
          <p>If a cell ID appears in both files, write the group name first in the labels file, such as <code>healthy:AAACCTG-1</code>. The form tells you when this is needed.</p>
        </>, "two files separate combine merge healthy disease batch second matrix"],
        ["species", "Confirm the species and identify transcription factors", <>
          <p>Change the species beside the filename. For <strong>Other / Not listed</strong>, you can supply a TF list CSV with one matching gene_symbol per row and an optional reference_gene_id. Use your own species’ symbols.</p>
          <p>Networks can be built for any species. The literature check, pathways and the Circos layout need a human or mouse project.</p>
          <Example>{`gene_symbol
GATA4
SOX9`}</Example>
          <p>CellOracle requires a supported built-in prior. Uploading a custom base GRN is unavailable. A TF list alone cannot enable CellOracle.</p>
        </>, "organism custom transcription factor"],
        ["ordering", "Supply gene statistics for trajectory filtering", <>
          <p>Pseudotime orders cells. Gene ordering describes each gene’s association with that order. Under <strong>Gene selection → Trajectory-aware filtering</strong>, choose calculation from pseudotime or upload unique gene names, p-values from 0 to 1 and optional non-negative variance.</p>
          <Example>{`gene,p_val,variance
GATA4,0.001,2.5
SOX9,0.02,1.25`}</Example>
          <p>The column order matters. Unmatched genes are ignored. At least one name must match the expression matrix.</p>
        </>],
      ]}/>
    </> },
    { id: "preprocessing", title: "Select genes", content: <>
      <p>Check the suggested scale against your original processing steps. Choosing the wrong scale can transform the same values twice. If unsure, check with the person who prepared the file.</p>
      <Definitions rows={[
        ["Raw counts", "Original counts. GRNScope normalizes them and applies a log transform."],
        ["Normalized", "Values already adjusted for sequencing depth. GRNScope applies the log transform."],
        ["Log-normalized", "Values already normalized and log transformed. GRNScope skips both steps."],
      ]}/>
      <Lessons rows={[
        ["detection", "Set a detection threshold", "Open More options → Gene selection. At the default threshold, a gene must be detected in at least 10% of the cells. A lower threshold can retain genes confined to small groups. Check Filtering details under Dataset & methods after processing."],
        ["variable", "Limit the gene set by variance", "Enable Variable-gene selection and enter a positive whole number under Genes to retain. Genes are ranked by variance. Prioritizing known TFs gives them space inside the total. A smaller set reduces computation and can also exclude real connections."],
        ["significance", "Keep genes associated with a trajectory", "Enable Trajectory-aware filtering when you want genes that vary along a meaningful cell ordering. Choose a significance threshold greater than 0 and at most 1. Smaller thresholds are stricter. Bonferroni correction accounts for multiple tests and may retain fewer genes. TF priority can favor significant TFs within the variable-gene limit."],
      ]}/>
      <p><strong>Check the retained set.</strong> In the sample, the default detection threshold keeps all 19 rows. If you restrict the analysis to the highest-variance genes, check that your target and candidate regulators both survive before comparing networks. A gene excluded here cannot appear later when you loosen the graph filters.</p>
      <Calculations chapter="preprocessing"/>
    </> },
    { id: "algorithms", title: "Configure a run", content: <>
      <p>In <strong>More options → Algorithms</strong>, check the selected methods. Expand a method to adjust its parameters. Start with defaults and record any changes. The <Link href="/algorithms" className={link}>algorithm catalog</Link> lets you filter by pseudotime, direction and sign, sort by speed and open each method’s assumptions, defaults, limitations and paper.</p>
      <Lessons rows={[
        ["choose", "Choose a starting method", <>For a quick association check, try <Link href="/algorithms/PEARSON" className={link}>Pearson</Link>. For directed candidates, inspect <Link href="/algorithms/GENIE3" className={link}>GENIE3</Link>. Directed methods assign a source and target. Signed methods distinguish positive and negative relationships. These properties are independent. Select multiple methods to compare their predictions.</>],
        ["disabled", "Check method requirements", "Use the catalog search and the Pseudotime, Direction and Sign filters together. Choose Fastest first to plan a smaller test. Time-dependent methods need uploaded or estimated pseudotime. CellOracle needs compatible species and prior settings. Recheck the selected methods after changing a file. Individual methods can impose tighter gene or cell limits."],
        ["maximum", "Set the maximum number of edges per target", "In More options → Result settings, this limits the number of top candidate regulators retained for each target during analysis. The default is 20, capped by the effective gene count and a limit of 100. Changing display filters later cannot recover discarded candidates."],
        ["bootstrap", "Choose a confidence run strategy", "Each bootstrap run samples cells with replacement and repeats the method. Automatic mode checks consecutive aggregate rankings from run 2. It stops after two consecutive Spearman correlations above 0.95, as early as run 3 or at most run 50. Fixed number runs exactly 2–50 times. More runs take longer. Use the same settings for comparable analyses."],
      ]}/>
    </> },
    { id: "methods", title: "Algorithm directory", content: <Methods/> },
    { id: "projects", title: "Manage projects", content: <>
      <p>After checking the method settings, select <strong>Start analysis</strong> and keep the upload page open. Copy the private link as soon as it appears. The original browser session uses a cookie to identify the owner. A saved private link gives read-only access if that cookie is lost.</p>
      <p>Home shows recent projects for your session. Expand the list to see older entries or open a card to return to its saved results.</p>
      <p>Return to <Link href="/projects" className={link}>Projects</Link> in the original browser session. Search by name, filter by status or change the sort order. Open a card to view results, or use its actions menu to rename, stop or delete a project.</p>
      <Lessons rows={[
        ["progress", "Track uploads, queues and runtime", "Wait until uploading finishes and save the private link. Queued jobs wait for server capacity. Running jobs continue on the server and results appear as methods finish. Open Dataset & methods for progress and runtime. In the archived demo, Pearson took 7 seconds and GRNVBEM took about 20 hours. Your file size, settings and queue can change this substantially."],
        ["runtime", "Read the runtime bars", "In Dataset & methods, use the times beside the completed methods for exact comparisons. Bar length scales with log₁₀(seconds + 1) relative to the longest completed method, with a 6% minimum for visible bars. Twice the length does not imply twice the time. A warning after a failed repeat can appear alongside the previous completed result. Inspect the message before treating it as a new output."],
        ["retry", "Stop a job or repeat a method", "Stop project halts active work and keeps partial results. In Dataset & methods, inspect each method’s status and error details. Use Cancel for a queued method and Stop for a running one. Select Retry or Run again when offered. Export important results before rerunning. To change files or setup, create a new project so the two analyses stay separate."],
        ["private", "Save, share and revoke access", <>Open <strong>Private link</strong> in the original session. Create a link if needed and copy the full address. If copying fails, select the address and copy manually. Anyone with it can view progress and download original inputs and results. Share only with trusted recipients. <strong>Revoke link</strong> disables that address. Create a new one to share again. Previously downloaded copies remain accessible.</>],
        ["email", "Request a completion email", "If available while a job is active, open Private link → Email me when the analysis ends, enter your address and select Notify me. Cancel email withdraws the request. The one-time email reports status. Save the private link separately. If mail fails, check the project directly."],
        ["retention", "Export before deletion", <>New projects are scheduled for removal 30 days after creation. See the date under Private link. Cleanup skips active computations. Export first, then use <strong>Projects → Project actions → Delete</strong> in the original session for early removal. This invalidates links and cannot be undone. See <Link href="/privacy" className={link}>Privacy &amp; data management</Link> for storage and access details.</>],
      ]}/>
    </> },
    { id: "results", title: "Calculate scores", content: <>
      <p>Open <strong>Filters → Algorithms</strong> on the graph. One selected method shows its own predictions. Multiple methods produce a consensus. Check the cluster, if available. Changing the display uses saved results. Open <strong>?</strong> beside a figure or settings panel for its calculation details.</p>
      <Definitions rows={[
        ["Evidence", "How high did this edge rank for its target? Each run gives a unique best candidate 1 and an absent edge 0. Evidence averages the rank scores across runs."],
        ["Confidence", "How often did the edge reach the recovery cutoff? Eight recoveries in ten runs give 80% confidence. This measures sensitivity to sampled cells."],
        ["Support", "How many selected methods contributed this edge? A minimum of two hides edges found by only one method."],
      ]}/>
      <Lessons rows={[
        ["recovery", "Set the recovery rank and minimum confidence", "Expand Confidence. With 20 retained candidates and Top 20% recovery, a rank of 4 qualifies and a rank of 5 misses. In an editable project, adjust Recovery rank from 1% to 99% and choose Recalculate confidence. This updates the project using saved runs. Use the example below to experiment without changing the project. Raising minimum confidence hides edges recovered too rarely. Neither value is a probability that regulation is real."],
      ]}/>
      <Calculations chapter="results"/>
      <RecoveryExample/>
      <Lessons rows={[
        ["consensus", "Combine evidence from multiple methods", "Consensus averages evidence and recovery over all selected methods, counting absent contributions as zero. For example, evidence of 0.9 and 0.6 across two methods averages to 0.75. Adding a third method without this edge lowers the mean to 0.50. Inspect support before comparing selections."],
        ["direction", "Interpret direction, sign and coverage", "Direction confidence measures the imbalance between evidence for opposite directions. Near zero means the two directions have similar support. Direction-aware methods contribute to this calculation. Signed methods vote on activation or repression using evidence weights. Sign confidence measures agreement among signed recoveries. With six positive, two negative and two unsigned recoveries, a positive prediction has 75% sign confidence and 80% sign coverage."],
        ["cutoffs", "Choose filters for a shortlist", "Start with the current settings and note the number of passing edges. Raise one threshold at a time. For a shared shortlist, increase Minimum supporting methods. For repeatability, raise Confidence. Check whether your conclusion changes with nearby cutoffs. A stable association can still be indirect or reflect a common cell state."],
      ]}/>
    </> },
    { id: "network", title: "Read the network", content: <>
      <p>In <Demo query="view=network">Network → Graph</Demo>, select a gene or edge to see its details. Use the plus and minus controls to zoom and Fit view to recenter. Select a sign count in the legend to isolate that effect, then choose <strong>all</strong> to restore both signs.</p>
      <NetworkKey/>
      <Lessons rows={[
        ["layouts", "Switch between graph layouts", "Force shows branches and neighborhoods. Hierarchical arranges directional layers. Hubs brings well-connected genes toward the center. Circular places genes around a ring. Circos groups regulatory flow by chromosome and needs matching human GRCh38 or mouse GRCm39 coordinates. Select a chromosome or ribbon to inspect its links. Position alone does not measure strength."],
        ["appearance", "Decode node size, line width and opacity", "Use the display controls to size nodes by target count, regulator count or total connections. Line width can show evidence or method support. Confidence below 0.5 appears lightest, 0.5 to below 0.8 is intermediate and at least 0.8 appears solid. A link without a verified confidence value can also appear solid, so check its details for the exact score."],
        ["regulator-pathways", "See the pathways of a regulator", <>Select a regulator with at least 5 displayed targets. <strong>Pathways of its targets</strong> lists the pathways that hold more of these targets than expected among your analyzed genes. Open one to see its genes, or point at it to show those edges. The result follows your filters. It needs a human or mouse project with at least 50 known genes, and works best with 500 or more. See <a className={link} href="#group-pathways">how pathways are tested</a>.</>, "pathway enrichment regulon function Reactome Gene Ontology"],
        ["tables", "Inspect a gene and isolate its neighbors", "In Overview, select a top gene or a distribution bar to inspect its edges. Open Genes or Edges, filter by gene name and select a column heading to sort. Select a gene and choose Show only this neighbourhood to focus. Use the return control to restore the network. Reopen a hidden panel with the side arrow. CSV saves table data."],
      ]}/>
      <p><strong>Check your graph.</strong> In the demo, choose Hubs, select SOX9 and compare the number of targets with its total degree. Use the sign counts to isolate activation and repression in turn. The nodes keep their positions while you compare. Drag the divider to give the table more space on a large screen.</p>
      <Calculations chapter="network"/>
    </> },
    { id: "exploration", title: "Explore predictions", content: <>
      <p>Start with a gene in <Demo query="panel=explorer">Gene explorer</Demo> or look for patterns across the network in <Demo query="panel=architecture">Architecture</Demo>. Check the selected methods and scope whenever you switch panels.</p>
      <Lessons rows={[
        ["profile", "Read a gene profile", "Select a gene and open Gene explorer. Compare incoming regulators with outgoing targets. Inspect the evidence by method, then check expression across cells. A missing prediction may have been filtered or omitted from a method’s retained candidates."],
        ["paths", "Find shared regulators and directed paths", "In Common regulators, paste up to 24 exact target names. In Shortest directed path, choose different From and To genes. The search follows resolved directions and returns one shortest route. Reverse the endpoints to ask the opposite question. No path means none was found in this selection."],
        ["communities", "Trace communities, hubs and motifs", "A community groups connected genes. Choose one to focus the matrix and table. Degree counts connections. Betweenness highlights genes on shortest paths and is approximate above 256 nodes. PageRank reflects connections from other well-connected genes. Mutual pairs link both ways. A feed-forward loop connects a source to a target directly and through a third gene. Three-cycles return to the starting gene."],
        ["scope", "Change the displayed community", "Rankings and motif counts use the whole filtered graph, including connections outside the chosen community. Architecture uses up to 5,000 edges in network rank order. Tighten the filters to focus this set. Select a gene in the table to open its profile."],
      ]}/>
      <p><strong>Try it in the demo.</strong> In Gene explorer, choose Common regulators and enter DMRT1 and CTNNB1. Read the coverage column before comparing evidence. Then open Architecture, change the ranking from Degree to Betweenness and select a gene from the table to return to its profile.</p>
      <Calculations chapter="exploration"/>
    </> },
    { id: "comparison", title: "Comparison", content: <>
      <p>Open <Demo query="view=comparison">Comparison → Agreement</Demo> with at least two eligible methods. Set the top list size and matching rule. Select a matrix square to inspect methods A and B, their shared edges and the edges unique to each.</p>
      <Lessons rows={[
        ["matching", "Define an edge match", "Adjacency treats A → B and B → A as the same pair. Direction keeps them separate. Direction + sign also separates activation, repression and unknown sign. Methods without the required outputs are omitted. Check the method count when changing modes."],
        ["metrics", "Compare lists by membership and rank", "Jaccard divides shared edges by distinct edges. If two lists of ten share four, their union contains sixteen and Jaccard is 0.25. Top-rank gives more weight to early matches. Spearman compares rank order, assigning missing edges the next rank after the longer list. Values near +1 indicate similar ordering. Agreement alone cannot establish accuracy."],
      ]}/>
      <AgreementExample/>
      <Calculations chapter="comparison"/>
      <Lessons rows={[
        ["output-table", "Check Method output against the graph", "Open Method output and choose an algorithm. Search by gene name, then sort by a column such as rank, evidence or confidence. Inspect the source, target, direction and sign together. Export the method CSV. Compare the SOX9 row against the consensus using the same cluster. A method can report the pair even when consensus filters hide it."],
        ["robustness", "Test sensitivity to one method", <>Open <Demo query="view=comparison&panel=robustness">Robustness</Demo> and select at least three directed methods other than CellOracle. Choose a top list size. Each column omits one method. Blue indicates an improved rank and red a worse rank. Check displaced edges and the fraction retained at different cutoffs. This tests dependence on the method selection.</>],
      ]}/>
    </> },
    { id: "groups", title: "Differential network analysis", content: <>
      <p><Demo data="demo-interferon" query="view=differential">Differential</Demo> shows what differs between two groups of cells, such as disease and healthy. It is available when you set up <a className={link} href="#cell-labels">differential network analysis</a> while creating a project and select at least one of Pearson, PPCOR, PIDC, GENIE3 or GRNBoost2. The project then uses only the compared cells.</p>
      <Lessons rows={[
        ["group-networks", "Switch between the two datasets", <>
          <p>Open the menu next to the project name. Choose a dataset to see its own results, or choose <strong>Differential</strong> to see what differs between the two.</p>
          <p>Every method runs on each dataset separately, with the same genes and the same number of cells, so you can compare them side by side. Trajectory and Perturbation are also separate. Pseudotime is estimated in each dataset on its own, so its values cannot be compared between the two.</p>
          <p><strong>Differential</strong> uses the five methods above. In a project with two datasets, CellOracle builds one network per dataset and none per cluster. <strong>Export project</strong> saves the results of the dataset you are viewing.</p>
        </>, "switch group healthy disease separate results dataset menu"],
        ["group-sample", "Read the interferon example", <>
          <p>The demo compares CD14+ monocytes from 8 people with lupus. Cells from each person were cultured for 6 hours with interferon-β or without it. The sample has 1,600 cells, 100 per person and group, and 120 genes. For an example with one dataset, open <Link href="/projects/demo" className={link}>Sex determination</Link>.</p>
          <p>GRNScope marks 18 of 28 regulators as changed, and 17 of these are more active with interferon. They include <em>IRF7</em> and <em>STAT1</em>, which are known to drive this response. Among edges of known regulators found by at least two methods, 30 change and about 17 of them may be noise, so read single edges as weak leads.</p>
          <p>The cells come from <a className={link} href="https://doi.org/10.1038/nbt.4042">Kang et al. 2018</a> (<a className={link} href="https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE96583">GSE96583</a>). To run them yourself, load the sample data in New project, open <strong>More options → Differential network analysis</strong> and select <strong>Try a sample</strong>, or <a className={link} href="/samples/grnscope-group-sample.zip" download>download the sample files ↓</a>.</p>
        </>, "interferon lupus demo Kang monocytes sample IRF7 STAT1"],
        ["group-regulators", "Find regulators that change", <>
          <p>Each row is a regulator. Its dot lies toward the group where its likely targets are more expressed. A gene is a likely target of its three best-ranked known regulators, averaged over the methods, in the network of either group. Select a row to see each donor and target.</p>
          <p>The figure below the list compares two changes: the regulator’s own expression and its activity. When both change, the regulator is a stronger lead. When only the activity changes, another regulator with the same targets may be the cause.</p>
          <p>Scores are averaged per donor before testing, because many cells from one person are not independent samples. The test is a paired t-test when at least 3 donors appear in both groups, and otherwise Welch’s t-test. A regulator is marked as changed when its Benjamini–Hochberg adjusted p-value is below 0.05 and the difference is at least 0.2 standard deviations. With fewer donors the differences appear without a test.</p>
        </>, "differential activity p-value donor pseudobulk replicate"],
        ["group-edges", "Find edges that change", <>
          <p>Each method builds one network per group from the same genes and the same number of cells. An edge changes when its average rank is 5 or better in one group and below 20 in the other. Smaller gene sets use smaller ranks, stated under the figure. Raise the number of agreeing methods for a shorter, more reliable list. Only edges with a known regulator appear at first. An arrow means that a method reported that direction.</p>
          <p><strong>Correlation</strong> shows how closely the two genes rise and fall together in each group, from −1 to 1. It is a Spearman correlation inside each donor, averaged over donors.</p>
          <p><strong>May be noise</strong> is an estimate. GRNScope splits each group into two random halves and builds their networks. Edges that change between two halves of the same group cannot come from the difference between the groups. <strong>Strongest edges in common</strong> uses the same halves. If two halves of one group share about as few edges as the two groups do, read single edges as weak leads.</p>
        </>, "differential network rewiring edges chance noise false positives correlation"],
        ["group-genes", "Find genes that change", <>
          <p>Each dot is a gene, placed by its average expression in the two groups. Genes on the dashed line are the same in both. Select a gene to see each donor and its likely regulators. The test across donors is the same as for regulators. Only the genes selected for the analysis are included.</p>
        </>, "differential expression genes donors scatter"],
        ["group-pathways", "Find pathways that change", <>
          <p>This shows what the changed genes have in common. Each bar is the share of a pathway’s analyzed genes that are higher in one group. The black mark is the same share among all analyzed genes, so a bar far past the mark stands out. Select a pathway to see its genes. In the interferon demo, all 19 analyzed genes of <em>Interferon alpha/beta signaling</em> are higher with interferon.</p>
          <p>The genes higher in each group are tested with a one-sided hypergeometric test against the known genes in your analysis, not the whole genome. A pathway needs at least 3 of these genes and a Benjamini–Hochberg adjusted p-value below 0.05. Pathways with mostly the same genes are shown once.</p>
          <p>Pathways come from <a className={link} href="https://reactome.org">Reactome</a> and the <a className={link} href="https://geneontology.org">Gene Ontology</a>, for human and mouse. The analysis needs at least 50 known genes. With only 100 or so, real pathways are easily missed, so an empty result does not mean that nothing changed.</p>
        </>, "pathway enrichment Reactome Gene Ontology GO function hypergeometric background"],
        ["group-limits", "Know the limits", "The networks are statistical, so a changed edge is a lead to test and not proof of changed regulation. Compare one cell type at a time where you can. A different mix of cell types, batch, sex or age can look like a change between groups. Regulators with shared targets often change together, so start with those whose own expression changes too."],

      ]}/>
    </> },
    { id: "trajectory", title: "Trajectory & activity", content: <>
      <p><Demo query="view=trajectory">Trajectory → Expression</Demo> requires uploaded or estimated pseudotime. Select a lineage and check that the early cells make sense for your question. Pseudotime measures relative progress. Its units have no fixed duration.</p>
      <Lessons rows={[
        ["map", "Locate early and late cells", "Each point represents a cell in a two-dimensional embedding. Follow the color scale from early to late. The density strip shows where cells concentrate. The dashed path summarizes the ordering in the embedding. Check the plotted cell count, especially where few points support the trend."],
        ["heatmap", "Read the gene expression timeline", "Find a gene to bring it into the timeline of up to 40 genes. Each row shows a fitted expression trend scaled from 0 to 1 across all lineages for that gene. Compare timing within a row. The CSV preserves fitted values before this display scaling. A constant trend has a scaled value of zero."],
        ["lag", "Trace an upstream gene and measure lag", "Choose a target and inspect its incoming regulators. Each circle marks the first point up to the peak where the fitted trend reaches half its range. Lag is target onset minus regulator onset. A positive lag places the target later. Flat trends lack a measurable onset. Timing alone cannot establish a causal relationship."],

        ["activity", "Measure relative target expression", <>Open <Demo query="view=trajectory&panel=activity">Regulatory activity</Demo> in Trajectory, or Network if pseudotime is unavailable. Choose a regulator with at least two directed targets. Within each cell, expression ranks run from 0 to 1 with ties averaged. The score averages target ranks regardless of sign. It uses the same data as inference, so it provides no independent validation. Expression and activity plots show up to 1,200 sampled cells. Trends use all matched lineage cells. Select <strong>All cells</strong> when offered for the full CSV.</>],
      ]}/>
      <p><strong>Try it in the demo.</strong> Find SOX9 in Gene expression timeline. Compare its peak in both lineages with the same row scale. Then switch to Regulatory activity and inspect the selected targets. Compare the time of the regulator’s own expression peak with the target score. They summarize different quantities.</p>
      <Calculations chapter="trajectory"/>
    </> },
    { id: "benchmark", title: "Benchmark", content: <>
      <p><Demo query="view=benchmark">Benchmark</Demo> compares predictions with your reference network. Check how many reference edges are eligible after gene matching and self-loop removal. A missing entry in an incomplete reference may still be a real connection.</p>
      <Lessons rows={[
        ["precision", "Follow a prediction through the benchmark", "In the demo, locate a method in Benchmark summary and note its AUPRC ratio and early precision ratio. Switch between precision–recall (PR) and receiver operating characteristic (ROC) below the table. Trace the method’s highlighted curve against the dashed baseline. Export the curve points to inspect the coordinates. Keep the reference and method selection fixed throughout."],
      ]}/>
      <CurveExample/>
      <Calculations chapter="benchmark"/>
      <Lessons rows={[
        ["ratios", "Interpret the demo result", "Compare the individual method with the Consensus row. A ratio of 1 is the chance benchmark for that measure. A ratio of 2 means twice the baseline. A method can rank well across all thresholds while recovering few correct edges at the very top. Use early precision when a short candidate list matters."],
      ]}/>
    </> },
    { id: "perturbation", title: "Perturbation", content: <>
      <p><Demo query="view=perturbation">Perturbation</Demo> requires a completed CellOracle analysis. Select a saved run to inspect modeled expression changes and cell movement. These are simulated outcomes that need independent validation.</p>
      <Lessons rows={[
        ["model", "Review model settings and scope", "In your own project, New run opens the regulator and target expression controls. Target expression is a non-negative modeled level across cells. The observed range and median give context. Clipping limits predictions to the observed expression range. Check the selected cluster and settings before comparing saved runs. Use the run selector to revisit a result. Review the summary across scopes before interpreting changes in a single group."],
        ["changes", "Read predicted expression changes", "Bars show the magnitude of mean change. Check the sign to distinguish increases from decreases. Expand a row for its expression distribution. Review out-of-range genes and OOD (out-of-distribution) diagnostics to see where the model extrapolates beyond observed values."],
        ["movement", "Compare movement with the randomized control", "Cell-state shift compares predicted movement with a randomized control. Hover an arrow for magnitudes or select it to pin. Mean shift summarizes distance. With pseudotime, Development impact compares movement with the estimated developmental flow. Positive alignment follows that flow and negative alignment opposes it. The perturbation score averages local alignment. Review the displayed control and p-value alongside it."],
      ]}/>
      <Calculations chapter="perturbation"/>
    </> },
    { id: "downloads", title: "Export & cite", content: <>
      <p>Open <strong>Export project</strong>. Choose <strong>Inputs</strong> for available original and prepared files. Expand <strong>Analysis outputs</strong> and use the output type menu to switch between network results, analysis tables, figures and perturbation results. Check the items and figure format you need. Select <strong>Export ZIP</strong>. The package includes a JSON manifest with settings and checksums.</p>
      <p>For one figure, check the current scope and filters, then use its <strong>Export</strong> menu. Choose SVG for editable graphics, PNG for a high-resolution image or CSV for values where available. Record the selected methods, thresholds and lineage alongside the export.</p>
      <Definitions rows={[
        ["rank, source, target", "Position in the ranked table and the two genes. Check direction before interpreting source as a regulator."],
        ["evidence, raw_score", "Rank-based evidence and the method’s original score. Raw scales differ between methods."],
        ["confidence", "Recovery fraction. runs_recovered and bootstrap_runs give the numerator and denominator. evidence_ci_lower and evidence_ci_upper bound the evidence interval when available."],
        ["direction, sign", "Orientation and predicted effect. direction_confidence and sign_confidence describe support for each assignment."],
        ["support", "Number of contributing methods. supporting_methods lists their names."],
      ]} />
      <Lessons rows={[
        ["reproduce", "Build a reproducible figure package", "For the SOX9 example, export the current network and its edge CSV. Save the Comparison matrix with the top-list size, matching mode and similarity metric. Include the Benchmark table and reference. Record the project date, scale, retained genes, CellOracle scope if relevant, number of runs, filter thresholds and selected methods. Keep the manifest beside your figures. Use its checksums to check that the input files have not changed."],
        ["citations", "Credit the software and data sources", <>In <Link className={link} href="/about#cite">About → How to cite</Link>, follow the references for GRNScope and each method you ran. Include BEELINE and the simulation source when using the demo. Cite Slingshot if it supplied the ordering. If you report pathways, cite <a className={link} href="https://reactome.org">Reactome</a> or the <a className={link} href="https://geneontology.org/docs/go-citation-policy/">Gene Ontology</a> with the release shown under the figure. Check <Link className={link} href="/about#license">Source &amp; license</Link> for the MIT license and separate third-party terms. Keep the private results link out of public material.</>],
      ]}/>
      <p>Save your files before the <Link className={link} href="/privacy#retention">30-day deletion date</Link>. Cite the <Link href="/about#cite" className={link}>software and methods</Link> when you publish.</p>
    </> },
    { id: "index", title: "Metric index", content: <ReferenceIndex/> },
    { id: "faq", title: "Resolve problems", content: <>
      <Lessons rows={[
        ["upload", "Correct rejected files and transposed matrices", <>Compare the first few rows with the <a className={link} href="#inputs">CSV example</a>. Export a comma-separated text file from the spreadsheet. Check for duplicate IDs, dates substituted for gene names, totals, empty rows, missing values, infinity and uneven row lengths. Transpose a CSV that has cells down the first column. For AnnData check the selected layer. Confirm each file is within 500 MB.</>, "invalid file too large error failed upload excel xlsx"],
        ["start-disabled", "Enable Start analysis", "Wait for inspection and algorithm loading. Select the species and scale manually if detection is inconclusive. Check Analysis name and select at least one compatible method under More options. Correct the issues listed in the form. If the algorithm list fails to load, retry when the analysis service is available.", "greyed out gray button cannot submit"],
        ["interrupted", "Recover an interrupted upload", "Check Projects in the same browser before submitting again. If a project exists, open it to see whether the upload completed. A project name alone does not confirm receipt of the files. If the transfer failed, check the connection and file size, then submit a fresh project from your local copy.", "stuck interrupted network timeout"],
        ["failed", "Distinguish a queue from a method failure", <>Open <strong>Dataset &amp; methods</strong>. A queued method is waiting. For a failure, read the method error and check input requirements, retained genes and matched cell counts. Retry a temporary interruption. If the inputs need correction, start a new project. Other completed methods can still have usable outputs. See <a href="#retry" className={link}>stop and retry options</a>.</>, "slow pending running stuck"],
        ["empty", "Restore an empty graph or missing gene", "Check that at least one method finished. Return to the full graph, clear table search and select all signs. Check the cluster and selected algorithms. Lower evidence, confidence, direction and sign thresholds, then reduce minimum support. Check Filtering details for discarded genes. Genes without visible edges can disappear from the graph.", "blank no results no edges missing nodes"],
        ["unavailable", "Restore unavailable result views", "Comparison needs multiple eligible outputs for pairwise agreement. Robustness needs three directed methods excluding CellOracle. Differential needs two groups set up with the project. Trajectory needs pseudotime, Benchmark needs matching ground truth and Perturbation needs a successful CellOracle run. For missing inputs, create a project with the required files.", "unavailable view greyed out"],
        ["lost", "Recover a project or private link", "Use the original browser profile and clear project search and status filters. A private window, another device or cleared cookies can lose owner access. Try the full saved private link. If it was revoked, the owner can create another before deletion. A project ID alone cannot restore access after both session and link are lost.", "lost expired invalid link access denied not found 404"],
        ["readonly", "Recognize read-only sessions", "The public demo and shared links are read-only. Return to the browser session that created the project. If that session is gone, use the saved link to download available files before the deletion date.", "read only permissions"],
        ["zip", "Recover a failed export", "Select Inputs or at least one available output. Wait for visualization data and keep the page open during preparation. Use Try again or Refresh available files if shown. Check browser download permissions and available disk space. Try a smaller set or a single panel’s Export menu.", "png svg csv failed download"],
        ["support", "Report a reproducible issue", <>Use <strong>Contact us</strong> on the affected page. Include the step that failed, the exact error, browser, file format, approximate dimensions and method name. Add a reply address if you need a response. Omit private links, raw data and identifying information. For a reproducible example, describe what happens with the sample.</>],
      ]}/>
      <div className="flex flex-wrap justify-between gap-4 rounded-xl bg-canvas p-4 text-sm"><Contact/><a href="#start" className={link}>Back to the walkthrough ↑</a></div>
    </> },
  ]} />;
}
