"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { getAccessPreference, setAccessPreference } from "../_lib/clientIdentity";

const DOCUMENT_LINKS = [
  ["/help", "Help"],
  ["/about", "About and citation"],
  ["/privacy", "Privacy"],
];
const LINK_STYLE = "cursor-pointer transition-colors hover:text-brand hover:underline";

function subscribe(listener: () => void) {
  window.addEventListener("grnscope:access-preference", listener);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener("grnscope:access-preference", listener);
    window.removeEventListener("focus", listener);
  };
}

export function RememberProjectAccess() {
  const preference = useSyncExternalStore(subscribe, getAccessPreference, () => null);
  return <label className="mr-auto flex items-center gap-2 text-xs text-slate-600">
    <input className="size-4 shrink-0 accent-brand" type="checkbox" checked={preference === "remember"} onChange={event => setAccessPreference(event.target.checked ? "remember" : "session")} />
    Remember this browser for one year to reopen private projects
  </label>;
}

function CookieChoices({ onChoose }: { onChoose: () => void }) {
  function choose(value: "remember" | "session") {
    setAccessPreference(value);
    onChoose();
  }

  return (
    <section
      aria-label="Project cookie settings"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs leading-5 text-slate-600"
    >
      <p className="min-w-0 flex-1 basis-72">
        <strong className="font-semibold text-slate-900">Returning to a private project?</strong>{" "}
        Remember this browser for one year to reopen bookmarked results, or use a session cookie.
      </p>
      <div className="flex flex-wrap items-center gap-x-4">
        <button
          type="button"
          className="min-h-10 rounded-lg bg-brand-soft px-3 py-1 text-xs font-semibold text-brand transition hover:bg-brand-line"
          onClick={() => choose("remember")}
        >
          Remember this browser
        </button>
        <button
          type="button"
          className="min-h-10 text-xs font-semibold text-slate-600 transition hover:text-slate-900 hover:underline"
          onClick={() => choose("session")}
        >
          Session only
        </button>
      </div>
    </section>
  );
}

export function DocumentNavigation() {
  const pathname = usePathname();
  const [editing, setEditing] = useState(false);

  return (
    <div className="mb-8 border-b border-slate-200 text-sm text-slate-600">
      <nav aria-label="Documentation" className="grid grid-cols-2 items-center gap-x-2 gap-y-1 sm:flex sm:gap-x-5">
        {DOCUMENT_LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}
            className="border-b-2 border-transparent py-2 hover:text-brand aria-[current=page]:border-brand aria-[current=page]:font-semibold aria-[current=page]:text-brand">
            {label}
          </Link>
        ))}
        <button type="button" aria-expanded={editing} aria-controls="document-cookie-settings"
          className={`py-2 text-left sm:ml-auto ${LINK_STYLE}`} onClick={() => setEditing(!editing)}>
          Cookie settings
        </button>
      </nav>
      <div id="document-cookie-settings" hidden={!editing} className="py-4">
        <CookieChoices onChoose={() => setEditing(false)} />
      </div>
    </div>
  );
}

export default function ProjectAccessPreferences() {
  const pathname = usePathname();
  const choice = useSyncExternalStore(subscribe, getAccessPreference, () => null);
  const [editing, setEditing] = useState(false);

  if (DOCUMENT_LINKS.some(([href]) => href === pathname)) return null;

  const isWorkspaceDetail =
    pathname.startsWith("/projects/") && pathname !== "/projects";

  return <footer className="border-t border-slate-200/80 bg-white py-4 text-xs leading-5 text-slate-500">
    <div className={isWorkspaceDetail ? "mx-auto max-w-[2400px] px-5 sm:px-6 lg:px-10" : "site-width"}>
      {!choice || editing ? (
        <div className="mb-3.5 border-b border-slate-100 pb-3.5">
          <CookieChoices onChoose={() => setEditing(false)} />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <p>
          GRNScope is free and open with no registration. Documentation and illustrations are licensed under{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/" rel="license" className="text-brand underline underline-offset-2">
            CC BY 4.0
          </a>.
        </p>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-600">
          {DOCUMENT_LINKS.filter(([href]) => href !== "/help").map(([href, label]) => (
            <Link key={href} href={href} className={LINK_STYLE}>{label}</Link>
          ))}
          {choice && !editing ? (
            <button type="button" className={LINK_STYLE} onClick={() => setEditing(true)}>Cookie settings</button>
          ) : null}
        </nav>
      </div>
    </div>
  </footer>;
}
