import Link from "next/link";
import packageInfo from "../../package.json";
import Guide, { link } from "../_components/Guide";
import { licenseUrl, sourceUrl } from "../_lib/projectLinks";
import MethodReferences from "./MethodReferences";
import SoftwareCitation from "./SoftwareCitation";

export const metadata = { title: "About & citation | GRNScope", description: "Cite GRNScope and the methods used in your analysis." };

export default function AboutPage() {
  return <Guide
    title="About GRNScope"
    intro="GRNScope brings multiple methods for inferring gene regulatory networks from single-cell RNA sequencing data into one interactive workspace."
    actions={
      <nav aria-label="Project information" className="mt-2 flex flex-wrap items-center gap-x-6 text-sm font-semibold text-brand">
        <Link href="/privacy" className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 4 6v5c0 5 4 8 8 10 4-2 8-5 8-10V6z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          Privacy &amp; data
        </Link>
        <a href={sourceUrl} className="inline-flex min-h-11 items-center gap-1.5 underline-offset-4 hover:underline">
          GitHub
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 13 13 3M4 3h9v9" />
          </svg>
        </a>
      </nav>
    }
    chapters={[
    { id: "cite", title: "How to cite", content: <>
      <SoftwareCitation version={packageInfo.version} />
      <p>Cite GRNScope along with each method used in your analysis. Include the input dataset, gene selection criteria and run settings so others can interpret and reproduce your figures.</p>
    </> },
    { id: "scope", title: "Research use", content: <>
      <p>Compare predictions for the same target across methods, examine stability across repeated samples and check how well ranked edges recover a reference network. Use the results to prioritize hypotheses for independent validation.</p>
      <p>The web server is free to use without registration. Explore the <Link className={link} href="/projects/demo">demo project</Link>, review the <Link className={link} prefetch={false} href="/help#sample">sample data sources</Link> or follow the <Link className={link} prefetch={false} href="/help">user guide</Link>.</p>
    </> },
    { id: "methods", title: "Method references", content: <>
      <p>Choose a method name for its assumptions and parameters, or a title for the original publication. GRNScope also uses the <a className={link} href="https://doi.org/10.1038/s41592-019-0690-6">BEELINE</a> framework and supports pseudotime estimation with <a className={link} href="https://doi.org/10.1186/s12864-018-4772-0">Slingshot</a>.</p>
      <MethodReferences />
    </> },
    { id: "license", title: "Source & license", content: <p>The <a className={link} href={sourceUrl}>GRNScope source code</a> is licensed under the <a href={licenseUrl} className={link}>MIT License</a>. Copyright (c) 2023 DeepOmics Lab. Integrated software and third-party datasets retain their own terms. This license does not apply to your uploads.</p> },
  ]} />;
}
