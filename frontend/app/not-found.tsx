import Link from "next/link";
import DocPage, { docLink } from "./_components/DocPage";

export default function NotFound() {
  return (
    <DocPage title="Page not found" intro="The address may be mistyped, or the page may have moved.">
      <p className="mt-6"><Link href="/" className={docLink}>Go to the home page</Link></p>
    </DocPage>
  );
}
