import type { Metadata } from "next";
import Link from "next/link";
import DocPage, { DocSection, docLink } from "../_components/DocPage";
import MethodReferences from "./MethodReferences";

export const metadata: Metadata = {
  title: "About and citation | GRNScope",
  description: "What GRNScope does, who can use it and how to cite it.",
};

function Reference({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className={docLink}>{children}</a>;
}

export default function AboutPage() {
  return (
    <DocPage
      title="About GRNScope"
      intro="GRNScope infers gene regulatory networks from single-cell RNA-seq data with several published methods, then lets you compare their predictions in one place."
    >
      <DocSection id="availability" title="Availability">
        <p>This website is free and open to all users, and there is no login requirement.</p>
      </DocSection>

      <DocSection id="cite" title="How to cite">
        <p>
          A paper describing GRNScope is in preparation. Until it is published, please cite this website by name and address, together with the publication of every method you used.
        </p>
      </DocSection>

      <DocSection id="methods" title="Methods and their publications">
        <MethodReferences />
        <p>
          Methods run through <Reference href="https://doi.org/10.1038/s41592-019-0690-6">BEELINE</Reference>, and <Reference href="https://doi.org/10.1186/s12864-018-4772-0">Slingshot</Reference> estimates pseudotime when none is supplied. The <Link href="/algorithms" className={docLink}>Algorithms</Link> page describes each method in full.
        </p>
      </DocSection>
    </DocPage>
  );
}
