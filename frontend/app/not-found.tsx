import Link from "next/link";
import StatusPage, { statusLink } from "./_components/StatusPage";

export default function NotFound() {
  return (
    <StatusPage title="Page not found" intro="The address may be mistyped, or the page may have moved.">
      <p className="mt-6"><Link href="/" className={statusLink}>Go to the home page</Link></p>
    </StatusPage>
  );
}
