import Link from "next/link";
import packageInfo from "../../package.json";
import Guide, { link } from "../_components/Guide";
import { licenseUrl, sourceUrl } from "../_components/SiteFooter";
import MethodReferences from "./MethodReferences";
import SoftwareCitation from "./SoftwareCitation";

export const metadata = { title: "About & citation | GRNScope", description: "Cite GRNScope and the methods used in your analysis." };

export default function AboutPage() {
  return <Guide title="About GRNScope" intro="GRNScope brings multiple methods for inferring gene regulatory networks from single-cell RNA sequencing data into one interactive workspace." chapters={[
    { id: "cite", title: "How to cite", content: <>
      <SoftwareCitation version={packageInfo.version} />
      <p>Cite GRNScope along with each method used in your analysis. Include the input dataset, gene selection criteria and run settings so others can interpret and reproduce your figures.</p>
    </> },
    { id: "scope", title: "Research use", content: <>
      <p>Compare predictions for the same target across methods, examine stability across repeated samples and check how well ranked edges recover a reference network. Use the results to prioritize hypotheses for independent validation.</p>
      <p>The web server is free to use without registration. Explore the <Link className={link} href="/projects/demo">demo project</Link> or follow the <Link className={link} href="/help">user guide</Link>.</p>
    </> },
    { id: "methods", title: "Method references", content: <>
      <p>Choose a method name for its assumptions and parameters, or a title for the original publication. GRNScope also uses the <a className={link} href="https://doi.org/10.1038/s41592-019-0690-6">BEELINE</a> framework and supports pseudotime estimation with <a className={link} href="https://doi.org/10.1186/s12864-018-4772-0">Slingshot</a>.</p>
      <MethodReferences />
    </> },
    { id: "license", title: "Source & license", content: <p>The <a className={link} href={sourceUrl}>GRNScope source code</a> is licensed under the <a href={licenseUrl} className={link}>MIT License</a> (© 2026 DeepOmics Lab). Integrated software and third-party datasets retain their own terms. This license does not apply to your uploads.</p> },
  ]} />;
}
