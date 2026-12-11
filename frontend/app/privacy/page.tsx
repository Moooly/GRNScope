import type { Metadata } from "next";
import Link from "next/link";
import DocPage, { DocSection, docLink } from "../_components/DocPage";

export const metadata: Metadata = {
  title: "Privacy and cookies | GRNScope",
  description: "What GRNScope stores, who can see it and how to delete it.",
};

export default function PrivacyPage() {
  return (
    <DocPage
      title="Privacy and cookies"
      intro="Your data stay private, and there is no tracking."
    >
      <DocSection id="data" title="Your data">
        <ul className="list-disc space-y-2 pl-5">
          <li>Uploaded files and results are stored on the GRNScope server, where the analysis runs.</li>
          <li>Other visitors can open a project only if you give them its private link. The people who run the server can access the files stored on it.</li>
          <li>A project is kept until you delete it from <Link href="/projects" className={docLink}>Projects</Link>. Deleting it permanently removes its files and results.</li>
          <li>Please do not upload data that could identify a person unless you are permitted to.</li>
        </ul>
      </DocSection>

      <DocSection id="cookies" title="Cookies">
        <p>GRNScope sets two cookies, both needed for the site to work. It uses no analytics, advertising or third-party cookies.</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><code className="text-sm">grnscope_client_id</code> is a random code that lets this browser open its own projects.</li>
          <li><code className="text-sm">grnscope_project_access</code> remembers whether to keep that access for a year or only for this session. You can change it in <strong>Cookie settings</strong>.</li>
        </ul>
        <p>Your result filters and a copy of your project list are also saved in the browser, to make pages load faster.</p>
      </DocSection>

      <DocSection id="contact" title="Messages">
        <p>
          An email address is never required. A message sent through the contact form includes your text, the page address, and this browser&apos;s random code, so that we can find the project you mean. Add your email only if you would like a reply.
        </p>
      </DocSection>

      <DocSection id="use" title="Use of results">
        <p>Results are computational predictions for research. They are not intended for diagnosis or treatment.</p>
      </DocSection>
    </DocPage>
  );
}
