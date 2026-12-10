import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sample analysis guide | GRNScope" };

export default function GuidePage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-slate-800">
      <h1 className="text-4xl font-bold tracking-tight">Sample analysis guide</h1>
      <p className="mt-4 leading-7">Explore a completed human dataset with 19 genes, 2,000 cells and 13 inference methods. The demo opens directly in the interactive results workspace.</p>
      <Link href="/projects/demo" className="mt-5 inline-block rounded-full bg-[#1b75a6] px-5 py-2.5 font-semibold text-white">Open interactive demo</Link>

      <h2 className="mb-3 mt-10 text-2xl font-bold">Read a result</h2>
      <ol className="list-decimal space-y-3 pl-6 leading-7">
        <li>In <strong>Network</strong>, choose one method and inspect a relationship. Evidence summarizes its relative rank among candidates for the same target. Confidence measures how often it was recovered across bootstrap samples of cells.</li>
        <li>Select several methods and increase the minimum support. A surviving relationship meets the support threshold across the selected methods. Use <strong>Comparison</strong> to see which methods agree on highly ranked edges.</li>
        <li>Open <strong>Trajectory</strong> and select a lineage to inspect how the regulator and target vary along pseudotime. The Elastic Net coefficient summarizes their conditional association in the fitted model. Experimental evidence is needed to establish causality.</li>
        <li>Use <strong>Benchmark</strong> to compare predictions with the supplied reference network. Interpret the metrics in light of which genes and interactions that reference covers.</li>
      </ol>

      <h2 className="mb-3 mt-10 text-2xl font-bold">Run the sample yourself</h2>
      <p className="leading-7">Download and unzip the sample. Choose <strong>New project</strong> on the home page. Upload <code>ExpressionData.csv</code> with genes in rows and cells in columns, select human and confirm that the values are already log-normalized. Use <code>PseudoTime.csv</code> for the supplied two lineages and <code>GroundTruthNetwork.csv</code> for benchmarking. Choose your methods and start the analysis.</p>
      <p className="mt-3 leading-7">Bookmark the project page to follow its progress. To reopen private results in a later browser session, choose <strong>Remember this browser</strong> in the project cookie settings. The project&apos;s <strong>Download</strong> menu lets you save inputs and selected outputs.</p>
      <a href="/samples/grnscope-sample-dataset.zip" download className="mt-4 inline-block font-semibold text-[#1b75a6] underline underline-offset-4">Download sample data</a>
    </main>
  );
}
