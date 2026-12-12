import { licenseUrl } from "../_lib/projectLinks";

export default function SiteFooter() {
  return (
    <footer className="mt-auto text-center">
      <a href={licenseUrl} className="inline-flex min-h-11 items-center px-3 text-xs font-medium text-slate-500 underline-offset-4 hover:text-brand hover:underline">
        MIT License
      </a>
    </footer>
  );
}
