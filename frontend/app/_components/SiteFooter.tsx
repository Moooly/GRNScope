import Link from "next/link";

export const sourceUrl = "https://github.com/Moooly/GRNScope";
export const licenseUrl = "https://opensource.org/license/mit/";

export default function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-slate-200 bg-white text-dense text-slate-600">
      <div className="site-width flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5">
        <span>© 2026 DeepOmics Lab</span>
        <nav aria-label="Project information" className="flex flex-wrap gap-x-5 gap-y-3 font-semibold [&_a:hover]:text-brand sm:gap-x-7">
          <Link href="/about">About &amp; citation</Link>
          <Link href="/privacy">Privacy</Link>
          <a href={licenseUrl}>MIT License</a>
          <a href={sourceUrl} className="inline-flex items-center gap-1">GitHub <span aria-hidden="true">↗</span></a>
        </nav>
      </div>
    </footer>
  );
}
