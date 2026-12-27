import Link from "next/link";
import Guide, { Definitions, link } from "../_components/Guide";

export const metadata = { title: "Privacy & data management | GRNScope", description: "How project access, private links, retention, deletion and browser storage work." };

export default function PrivacyPage() {
  return <Guide title="Privacy & data management" intro="New projects are private by default and scheduled for deletion 30 days after creation. Save your private link and export any files you need to keep." chapters={[
    { id: "access", title: "Project access", content: <>
      <Definitions rows={[
        ["Original session", "View, download, edit and delete your projects. You can also revoke a private link and create a new one."],
        ["Private link", "Anyone with the complete link can view progress and download original inputs, settings and results. The link alone gives no editing or deletion rights."],
        ["Other visitors", "A project name, ID or ordinary page address alone gives no access. The demonstration project is public."],
      ]} />
      <p>Keep private links out of public documents and support messages. To disable a link, open the project in your original session and select <strong>Private link</strong>, then <strong>Revoke link</strong>. This cannot recall files someone already downloaded.</p>
    </> },
    { id: "uploads", title: "What we store", content: <>
      <p>The server stores uploaded files, project names, settings, job records, intermediate data and results so it can process your analysis and serve downloads. Server administrators may have access for maintenance.</p>
      <p className="rounded-xl border border-brand-line bg-brand-tint px-4 py-3"><strong>Before uploading</strong>, remove identifying information from data, filenames, cell labels and project names. Do not submit identifiable patient data, confidential clinical records or restricted datasets.</p>
    </> },
    { id: "retention", title: "Retention & deletion", content: <>
      <p>New projects are scheduled for automatic removal 30 days after creation. Check the date under <strong>Private link</strong>. Cleanup runs hourly while the service is online and skips active computations. Projects created before this policy without a deletion date stay on the previous policy.</p>
      <p>To delete earlier, open <Link href="/projects" className={link}>Projects</Link> in the original session and choose <strong>Delete</strong> in the project menu. Deletion removes project files and invalidates the private link. The application offers no restore option. Hosting backups, if any, are managed separately.</p>
      <p>Closing a browser or clearing cookies can end your access while the project remains on the server. <Link prefetch={false} href="/help#downloads" className={link}>Export your files</Link> before the deadline.</p>
    </> },
    { id: "browser", title: "Browser storage", content: <p>The session cookie <code className="break-all text-sm">grnscope_client_id</code> identifies the owner browser without a login. Session storage caches the project list. Local storage can remember visualization settings. On a shared device, clear site data and private links from browser history when finished.</p> },
    { id: "contact", title: "Email & support", content: <>
      <p>When available, optional completion emails include the project ID and outcome. Save the private link separately. Your notification address is removed from the project after delivery, cancellation or the final failed attempt.</p>
      <p>Contact requests send your message, any reply address and relevant page, project or algorithm details to support. Mailbox records are separate from project storage. Use <strong>Contact us</strong> for privacy questions.</p>
    </> },
  ]} />;
}
