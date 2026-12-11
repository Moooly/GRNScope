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
const LINK_STYLE = "cursor-pointer transition-colors hover:text-[#1b75a6] hover:underline";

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
    <input type="checkbox" checked={preference === "remember"} onChange={event => setAccessPreference(event.target.checked ? "remember" : "session")} />
    Remember this browser for one year to reopen private projects
  </label>;
}

function CookieChoices({ onChoose }: { onChoose: () => void }) {
  function choose(value: "remember" | "session") {
    setAccessPreference(value);
    onChoose();
  }

  return (
    <section aria-label="Project cookie settings" className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <p className="basis-full"><strong>Returning to a private project?</strong> Remember this browser for one year to reopen bookmarked results. With a session cookie, access expires when the browser ends the session.</p>
      <button type="button" className="font-semibold text-[#1b75a6] hover:underline" onClick={() => choose("remember")}>Remember this browser</button>
      <button type="button" className="font-semibold text-slate-700 hover:underline" onClick={() => choose("session")}>Use session only</button>
    </section>
  );
}

export function DocumentNavigation() {
  const pathname = usePathname();
  const [editing, setEditing] = useState(false);

  return (
    <div className="mb-8 border-b border-slate-200 text-sm text-slate-600">
      <nav aria-label="Documentation" className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {DOCUMENT_LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}
            className="border-b-2 border-transparent py-2 hover:text-[#1b75a6] aria-[current=page]:border-[#1b75a6] aria-[current=page]:font-semibold aria-[current=page]:text-[#1b75a6]">
            {label}
          </Link>
        ))}
        <button type="button" aria-expanded={editing} aria-controls="document-cookie-settings"
          className={`py-2 sm:ml-auto ${LINK_STYLE}`} onClick={() => setEditing(!editing)}>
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

  return <footer className="border-t border-slate-200 bg-white px-6 py-5 text-sm text-slate-600">
    <div className="mx-auto max-w-[1100px]">
      {!choice || editing ? (
        <div className="mb-5 border-b border-slate-100 pb-5">
          <CookieChoices onChoose={() => setEditing(false)} />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="space-y-1">
          <p>GRNScope is free to use and requires no registration.</p>
          <p>
            Original GRNScope documentation and illustrations are licensed under{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" rel="license" className="text-[#1b75a6] underline underline-offset-2">
              CC BY 4.0
            </a>.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2">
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
