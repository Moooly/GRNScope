import type { Metadata } from "next";
import Link from "next/link";
import DocPage, { DocSection, DocTable, docLink } from "../_components/DocPage";

export const metadata: Metadata = {
  title: "Help | GRNScope",
  description: "How to prepare data, run an analysis and read the results in GRNScope.",
};

const CONTENTS = [
  ["start", "Quick start"],
  ["inputs", "Input files"],
  ["settings", "Analysis settings"],
  ["results", "Reading the results"],
  ["return", "Coming back and sharing"],
  ["time", "Run time and limits"],
];

export default function HelpPage() {
  return (
    <DocPage
      title="Help"
      intro="How to prepare your data, run an analysis and read the results."
    >
      <nav aria-label="On this page" className="mt-6 grid gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-white p-4 text-sm min-[360px]:grid-cols-2 sm:grid-cols-3 sm:p-5">
        {CONTENTS.map(([id, label]) => <a key={id} href={`#${id}`} className={docLink}>{label}</a>)}
      </nav>

      <DocSection id="start" title="Quick start">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Open <Link href="/projects" className={docLink}>Projects</Link> and choose <strong>New project</strong>.</li>
          <li>Choose <strong>Load sample data</strong>, or drop in your own expression matrix.</li>
          <li>Check the species, the matrix values and the selected methods, then choose <strong>Start analysis</strong>.</li>
          <li>Follow the progress on the project page. Each method&apos;s results appear as soon as it finishes.</li>
        </ol>
        <p>
          To see finished results first, open the <Link href="/projects/demo" className={docLink}>demo project</Link>: 19 human genes in 2,000 cells, analysed with 13 methods.
        </p>
      </DocSection>

      <DocSection id="inputs" title="Input files">
        <p>
          Only the expression matrix is required. To check the formats, <a href="/samples/grnscope-sample-dataset.zip" download className={docLink}>download the sample data</a>.
        </p>
        <DocTable
          head={["File", "Format", "Used for"]}
          rows={[
            ["Expression matrix", "CSV with genes in rows and cells in columns, or an AnnData .h5ad file", "Every analysis"],
            ["Pseudotime", "CSV with one row per cell and one column per lineage; NA where a cell is not in that lineage", "Trajectory methods and the Trajectory view. Without it, Slingshot estimates pseudotime."],
            ["Reference network", "CSV with regulator and target columns; a sign column (+ or −) is optional", "The Benchmark view"],
            ["TF list", "CSV with a gene_symbol column", "Species that are not in the list"],
          ]}
        />
        <p>Each file can be up to 500 MB.</p>
      </DocSection>

      <DocSection id="settings" title="Analysis settings">
        <p>The defaults suit most datasets. These choices matter most:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Matrix values.</strong> Raw counts are normalized and log-transformed. Normalized values are log-transformed. Log-normalized values are used as they are. GRNScope suggests one; please check it.</li>
          <li><strong>Gene selection.</strong> By default, genes detected in fewer than 10% of cells are removed. You can also keep the most variable genes, or genes that change along pseudotime.</li>
          <li><strong>Methods.</strong> Choose one or several. The <Link href="/algorithms" className={docLink}>Algorithms</Link> page explains what each method assumes and needs.</li>
          <li><strong>Confidence runs.</strong> Every method is repeated on random samples of your cells, 2 to 50 times, to show which regulations are stable.</li>
        </ul>
      </DocSection>

      <DocSection id="results" title="Reading the results">
        <p>Results open in the <strong>Network</strong> view. The other views answer different questions about the same analysis.</p>
        <DocTable
          head={["View", "Question it answers", "How to read it"]}
          rows={[
            ["Network", "Which genes regulate which?", "An arrow marks activation, a bar marks repression, and no tip means the sign is unknown. Dashed edges have no known direction."],
            ["Comparison", "Do the methods agree?", "Edges found by several methods are better supported than edges found by one."],
            ["Trajectory", "When do genes change?", "Expression of a regulator and its target along pseudotime, one lineage at a time."],
            ["Benchmark", "How well does each method recover reference interactions?", "AUPRC ratio = 1 means the method matches the random baseline for your reference network. A ratio above 1 is better than random. Early precision ratio uses the same baseline of 1."],
            ["Perturbation", "What if a gene were changed?", "CellOracle predicts how cells shift. Needs a finished CellOracle run."],
          ]}
        />
        <p>Two numbers describe each regulation:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Evidence</strong> (0 to 1) is how highly the regulator ranks among all candidates for the same target. 1 is the top rank.</li>
          <li><strong>Confidence</strong> (0 to 1) is how often the regulation was found again across the repeated runs.</li>
        </ul>
        <p>Both describe how the methods behave on your data. They are not probabilities that a regulation is real, which needs experimental evidence.</p>
        <p>Use <strong>Export project</strong> on the project page to save networks, figures and tables, with the settings needed to reproduce them.</p>
      </DocSection>

      <DocSection id="return" title="Coming back and sharing">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Same browser.</strong> Your projects are listed under <Link href="/projects" className={docLink}>Projects</Link>. Choose <strong>Remember this browser</strong> in <strong>Cookie settings</strong> to keep them for a year; otherwise access ends with the browser session.</li>
          <li><strong>Any other browser, or a colleague.</strong> On the project page, choose <strong>Private link</strong> and copy it. The link shows progress and results but cannot change or delete anything. You can turn it off at any time.</li>
        </ul>
        <p>There is no account to recover. If you clear your cookies, only a private link you saved will still open the project.</p>
      </DocSection>

      <DocSection id="time" title="Run time and limits">
        <p>
          Run time depends on the method and on the number of genes and cells. In the demo, 11 of the 13 methods each finished within 8 minutes. GRISLI took 34 minutes and GRNVBEM about 20 hours. The methods that Load sample data selects each took under 3 minutes.
        </p>
        <p>You can close the page while an analysis runs, and stop any method without losing the others.</p>
      </DocSection>
    </DocPage>
  );
}
