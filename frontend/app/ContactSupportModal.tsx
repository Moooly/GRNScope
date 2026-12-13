"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";

import { API_BASE } from "./_lib/apiConfig";
import { apiFetch } from "./_lib/clientIdentity";
import { modalDialog } from "./_lib/modalDialog";
import { MODAL_EXIT_MS } from "./_lib/motion";
import { useEscapeKey } from "./_lib/useEscapeKey";

export type ContactSupportContext = {
  question?: string;
  pageUrl?: string;
  projectId?: string;
  algorithmId?: string;
};

type ContactSupportModalProps = {
  open: boolean;
  context: ContactSupportContext;
  onClose: () => void;
};

function projectIdFromPageUrl(pageUrl?: string | null) {
  const fallbackUrl =
    typeof window !== "undefined" ? window.location.href : "";
  const candidate = pageUrl || fallbackUrl;
  if (!candidate) return "";

  try {
    const pathname = new URL(candidate, fallbackUrl || "http://localhost").pathname;
    const match = pathname.match(/^\/projects\/([^/?#]+)/);
    if (!match?.[1]) return "";
    const projectId = decodeURIComponent(match[1]);
    return projectId === "sample" ? "demo" : projectId;
  } catch {
    const match = candidate.match(/\/projects\/([^/?#]+)/);
    if (!match?.[1]) return "";
    const projectId = decodeURIComponent(match[1]);
    return projectId === "sample" ? "demo" : projectId;
  }
}

export default function ContactSupportModal({
  open,
  context,
  onClose,
}: ContactSupportModalProps) {
  const [question, setQuestion] = useState("");
  const [projectIdInput, setProjectIdInput] = useState("");
  const [replyToEmail, setReplyToEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const [isClosing, setIsClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const titleId = useId();

  useEscapeKey(open, requestClose);

  useEffect(() => {
    if (!open) return;

    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    setIsClosing(false);
    setQuestion(context.question || "");
    setProjectIdInput(context.projectId || projectIdFromPageUrl(context.pageUrl));
    setReplyToEmail("");
    setStatus("idle");
    setErrorMessage("");
  }, [context, open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  function requestClose() {
    if (isClosing) return;

    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsClosing(false);
      onClose();
    }, MODAL_EXIT_MS);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion) {
      setStatus("error");
      setErrorMessage("Please describe the question.");
      return;
    }

    setStatus("sending");
    setErrorMessage("");
    const trimmedProjectId = projectIdInput.trim();

    try {
      const response = await apiFetch(`${API_BASE}/contact`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          question: trimmedQuestion,
          reply_to_email: replyToEmail.trim() || null,
          // Drop the fragment: it can hold a private project link.
          page_url: (context.pageUrl || window.location.href).split("#")[0],
          project_id: trimmedProjectId || null,
          algorithm_id: context.algorithmId || null,
        }),
      });

      if (!response.ok) {
        let detail = "GRNScope could not send the message. Please try again later.";
        try {
          const payload = await response.json();
          if (typeof payload?.detail === "string") {
            detail = payload.detail;
          }
        } catch {
          // Keep the friendly fallback.
        }
        throw new Error(detail);
      }

      setStatus("sent");
      setQuestion("");
      setProjectIdInput("");
      setReplyToEmail("");
    } catch (error) {
      setStatus("error");
      setErrorMessage(error instanceof Error ? error.message : "GRNScope could not send the message.");
    }
  }

  return (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-2 sm:px-6 sm:py-8 ${
        isClosing ? "animate-modal-overlay-out" : "animate-modal-overlay"
      }`}
      onClick={requestClose}
    >
      <div
        ref={modalDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 sm:max-h-[calc(100dvh-4rem)] sm:p-6 text-slate-900 shadow-2xl shadow-slate-900/20 ${
          isClosing ? "animate-modal-panel-out" : "animate-modal-panel"
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-brand">
              Contact
            </p>
            <h2 id={titleId} className="mt-2 text-xl font-bold tracking-tight text-ink sm:text-2xl">
              How can we help?
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Describe the question or error you encountered. The current page will be included automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close contact form"
            className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-ink"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <path d="m3 3 10 10M3 13 13 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {status === "sent" ? (
          <div className="mt-6 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm font-bold text-emerald-700">
            Message sent. We will review it soon.
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
            <label className="block">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
                Project ID (optional)
              </span>
              <input
                value={projectIdInput}
                onChange={(event) => setProjectIdInput(event.target.value)}
                type="text"
                maxLength={120}
                autoCapitalize="none"
                spellCheck={false}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm font-semibold text-slate-900 outline-none transition placeholder:font-sans placeholder:text-slate-500 focus:border-brand focus:ring-4 focus:ring-sky-100"
                placeholder="Project ID"
              />
            </label>

            <label className="block">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
                Your question
              </span>
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                rows={6}
                maxLength={4000}
                className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-brand focus:bg-white focus:ring-4 focus:ring-sky-100"
                placeholder="Describe the problem, what you expected, or what you need help with."
              />
            </label>

            <label className="block">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">
                Email for reply (optional)
              </span>
              <input
                value={replyToEmail}
                onChange={(event) => setReplyToEmail(event.target.value)}
                type="email"
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-brand focus:ring-4 focus:ring-sky-100"
                placeholder="name@example.com"
              />
            </label>

            {status === "error" && (
              <p className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                {errorMessage}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={requestClose}
                className="grn-action grn-action-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={status === "sending"}
                className="grn-action grn-action-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === "sending" ? "Sending..." : "Send message"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
