import Link from "next/link";

export function NewProjectButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="grn-action grn-action-primary" onClick={onClick}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M10 3.5v13m-6.5-6.5h13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      New project
    </button>
  );
}

export function DemoLink() {
  return (
    <Link href="/projects/demo-interferon" className="grn-action grn-action-secondary">
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M6 4.6a.7.7 0 0 1 1.04-.61l9 5.4a.71.71 0 0 1 0 1.22l-9 5.4A.7.7 0 0 1 6 15.4Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      </svg>
      Open demo
    </Link>
  );
}
