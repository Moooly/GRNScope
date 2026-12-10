"use client";

import { useState, useSyncExternalStore } from "react";
import { getAccessPreference, setAccessPreference } from "../_lib/clientIdentity";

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

export default function ProjectAccessPreferences() {
  const choice = useSyncExternalStore(subscribe, getAccessPreference, () => null);
  const [editing, setEditing] = useState(false);

  function choose(value: "remember" | "session") {
    setAccessPreference(value);
    setEditing(false);
  }

  return <footer className="border-t border-slate-200 bg-white px-6 py-4 text-sm text-slate-700">
    <div className="mx-auto max-w-[1100px]">
      {choice && !editing ? (
        <button type="button" className="font-semibold text-[#1b75a6] hover:underline" onClick={() => setEditing(true)}>
          Project cookie settings
        </button>
      ) : (
        <section aria-label="Project cookie settings" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <p className="max-w-2xl"><strong>Returning to a private project?</strong> Remember this browser for one year to reopen bookmarked results. With a session cookie, access expires when the browser ends the session.</p>
          <button type="button" className="font-semibold text-[#1b75a6] hover:underline" onClick={() => choose("remember")}>Remember this browser</button>
          <button type="button" className="font-semibold text-slate-700 hover:underline" onClick={() => choose("session")}>Use session only</button>
        </section>
      )}
    </div>
  </footer>;
}
