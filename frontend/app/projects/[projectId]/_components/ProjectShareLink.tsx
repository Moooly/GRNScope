"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../../../_lib/apiConfig";
import { apiFetch, shareLinkFor } from "../../../_lib/clientIdentity";
import { useEscapeKey } from "../../../_lib/useEscapeKey";

const PILL = "inline-flex items-center rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-bold";
const secondary = "text-xs font-semibold text-brand underline-offset-4 hover:underline disabled:opacity-50";
type LinkInfo = {
  token: string | null;
  notifications: boolean;
  notification_state: "pending" | "off" | "sent" | "failed";
};
type Props = { projectId: string; submitted?: boolean; status?: string; uploading?: boolean; expiresAt?: number };

export default function ProjectShareLink({ projectId, submitted = false, ...props }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  function close() {
    if (submitted) {
      const url = new URL(window.location.href);
      url.searchParams.delete("submitted");
      window.history.replaceState(null, "", url);
    } else setOpen(false);
  }
  useEscapeKey(open, close);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  if (submitted) return (
    <section aria-label="Save your results link" className="grn-enter mb-5 rounded-2xl border border-brand-line bg-white p-4 shadow-sm shadow-ink/5 sm:p-5">
      <LinkPanel projectId={projectId} {...props} submitted close={close} />
    </section>
  );
  return (
    <div ref={root}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className={`${PILL} text-brand hover:border-brand/40 hover:bg-white`}>Private link</button>
      {open && (
        <div role="dialog" aria-label="Private link" className="absolute left-0 top-full mt-2 w-full max-w-[26rem] rounded-xl border border-slate-200 bg-white p-4 shadow-lg shadow-slate-900/10">
          <LinkPanel projectId={projectId} {...props} close={close} />
        </div>
      )}
    </div>
  );
}

function LinkPanel({ projectId, submitted, uploading, status, expiresAt, close }: Props & { close: () => void }) {
  const [info, setInfo] = useState<LinkInfo>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copyLabel, setCopyLabel] = useState("Copy link");
  const input = useRef<HTMLInputElement>(null);
  const base = `${API_BASE}/projects/${projectId}`;
  const url = info?.token ? shareLinkFor(projectId, info.token) : "";
  const active = uploading || status === "Running" || status === "Queued";
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`${base}/share-link`, { signal: controller.signal, cache: "no-store" })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => { if (!controller.signal.aborted) setInfo(data); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load your link."); });
    return () => controller.abort();
  }, [base, attempt]);

  async function update(method: "POST" | "DELETE" | "PUT", body?: FormData) {
    setBusy(true);
    setError("");
    try {
      const action = method === "PUT" ? "completion-email" : "share-link";
      const response = await apiFetch(`${base}/${action}`, { method, body });
      if (!response.ok) throw new Error();
      const changes = await response.json();
      setInfo(current => ({ ...current, ...changes }));
      setCopyLabel("Copy link");
    } catch {
      setError(method === "PUT" ? "Could not update notifications. Check the address and try again." : "Could not change this link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(url);
      setCopyLabel("Copied");
    } catch {
      setCopyLabel("Copy manually");
    }
  }

  return (
    <div className="relative text-sm text-slate-600">
      <button type="button" aria-label="Dismiss private link" onClick={close} className="absolute -right-2 -top-2 grid size-9 place-items-center rounded-full text-xl text-slate-500 hover:bg-slate-100">×</button>
      <div className="flex flex-wrap items-center gap-2 pr-7">
        <h2 className="text-base font-bold tracking-tight text-ink">{submitted ? "Save your private results link" : "Private results link"}</h2>
        {submitted && <span role="status" className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-strong">
          {uploading ? "Uploading · keep this tab open" : status?.replace(/([a-z])([A-Z])/g, "$1 $2") || "Submitted"}
        </span>}
      </div>
      <div className={submitted ? "mt-2 grid gap-3 lg:grid-cols-[1fr_minmax(22rem,40%)] lg:items-center lg:gap-8" : "mt-2 space-y-3"}>
        <p className="leading-6">
          {submitted && "Use this link after your session ends. "}
          Anyone with the link can view progress and download inputs and results. Only the original session can make changes.
        </p>
        {url ? (
          <div className="flex min-w-0 gap-2">
            <input ref={input} readOnly aria-label="Private link address" value={url} onFocus={event => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-canvas px-3 py-2 font-mono text-xs text-slate-700" />
            <button type="button" aria-live="polite" onClick={copy} className="shrink-0 rounded-lg bg-brand px-3.5 py-2.5 text-xs font-bold text-white hover:bg-brand-strong">{copyLabel}</button>
          </div>
        ) : info ? (
          <button type="button" disabled={busy} className="grn-action grn-action-primary" onClick={() => update("POST")}>Create private link</button>
        ) : error ? (
          <button type="button" className={secondary} onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry</button>
        ) : <p role="status">Loading link…</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {expiresAt && <span>Scheduled deletion · {new Date(expiresAt * 1000).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</span>}
        {url && <button type="button" disabled={busy} onClick={() => update("DELETE")} className={`${secondary} hover:text-rose-700`}>Revoke link</button>}
        {info?.notification_state === "pending" && <span role="status">Email requested · <button type="button" className={secondary} disabled={busy} onClick={() => update("PUT", new FormData())}>Cancel email</button></span>}
        {info?.notification_state === "sent" && <span>Completion email sent</span>}
        {info?.notification_state === "failed" && <span role="alert">Email delivery failed. Use your saved link.</span>}
      </div>
      {info?.notifications && active && info.notification_state === "off" && (
        <details className="mt-3">
          <summary className="w-fit text-xs font-semibold text-brand">Email me when the analysis ends (optional)</summary>
          <form className="mt-2 flex max-w-md gap-2" onSubmit={event => { event.preventDefault(); void update("PUT", new FormData(event.currentTarget)); }}>
            <input type="email" name="email" required maxLength={254} aria-label="Completion email (optional)" placeholder="Your email address" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2" />
            <button disabled={busy} className="grn-action grn-action-secondary">Notify me</button>
          </form>
          <p className="mt-2 text-xs">One status email only. Save the link separately to access your data.</p>
        </details>
      )}
      {error && <p role="alert" className="mt-3 text-xs font-semibold text-rose-700">{error}</p>}
    </div>
  );
}

export function SharedProjectBadge() {
  return <span className={`${PILL} text-slate-600`}>Shared with you · read only</span>;
}
