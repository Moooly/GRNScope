"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../../../_lib/apiConfig";
import { apiFetch, shareLinkFor } from "../../../_lib/clientIdentity";
import { useEscapeKey } from "../../../_lib/useEscapeKey";

const PILL =
  "inline-flex items-center rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-bold";

/** The owner's private, read-only link: bookmark it or send it to a colleague. */
export default function ProjectShareLink({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "copied" | "error">("idle");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEscapeKey(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  async function send(method: "GET" | "POST" | "DELETE") {
    setState("busy");
    try {
      const response = await apiFetch(`${API_BASE}/projects/${projectId}/share-link`, { method });
      if (!response.ok) throw new Error();
      setToken((await response.json()).token ?? null);
      setState("idle");
    } catch {
      setState("error");
    }
  }

  function toggle() {
    if (!open) void send("GET");
    setOpen(!open);
  }

  async function copy() {
    if (!token) return;
    inputRef.current?.select();
    try {
      await navigator.clipboard.writeText(shareLinkFor(projectId, token));
      setState("copied");
    } catch {
      // The link is selected, so the reader can still copy it by hand.
    }
  }

  return (
    <div ref={rootRef}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`${PILL} text-[#1b75a6] transition-colors hover:border-[#1b75a6]/40 hover:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/20`}
      >
        Private link
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Private link"
          className="absolute left-0 top-full mt-2 w-full max-w-[25rem] rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-lg shadow-slate-900/10"
        >
          <p className="leading-6">
            Open this project from any browser. Anyone with the link can view and download the results, but cannot change them.
          </p>
          {token ? (
            <>
              <div className="mt-3 flex gap-2">
                <input
                  ref={inputRef}
                  readOnly
                  aria-label="Private link address"
                  value={shareLinkFor(projectId, token)}
                  onFocus={(event) => event.currentTarget.select()}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
                />
                <button type="button" onClick={copy} className="shrink-0 rounded-lg bg-[#1b75a6] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#155f87]">
                  {state === "copied" ? "Copied" : "Copy"}
                </button>
              </div>
              <button type="button" disabled={state === "busy"} onClick={() => void send("DELETE")} className="mt-3 text-xs font-semibold text-slate-500 hover:text-rose-600 disabled:opacity-50">
                Turn off this link
              </button>
            </>
          ) : (
            <button type="button" disabled={state === "busy"} onClick={() => void send("POST")} className="mt-3 rounded-lg bg-[#1b75a6] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#155f87] disabled:opacity-50">
              Create link
            </button>
          )}
          {state === "error" ? (
            <p role="alert" className="mt-3 text-xs font-semibold text-rose-600">That did not work. Please try again.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SharedProjectBadge() {
  return <span className={`${PILL} text-slate-600`}>Shared with you · read only</span>;
}
