"use client";

const CLIENT_COOKIE_NAME = "grnscope_client_id";
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function createClientId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readClientCookie() {
  if (typeof document === "undefined") return null;

  const prefix = `${CLIENT_COOKIE_NAME}=`;
  try {
    const value = document.cookie
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith(prefix));
    return value ? decodeURIComponent(value.slice(prefix.length)) : null;
  } catch {
    return null;
  }
}

function writeClientCookie(value: string) {
  if (typeof document === "undefined") return;

  document.cookie = [
    `${CLIENT_COOKIE_NAME}=${encodeURIComponent(value)}`,
    ...(document.location?.protocol === "https:" ? ["Secure"] : []),
    "Path=/",
    "SameSite=Lax",
  ].join("; ");
}

// Some browsers silently discard writes. Keep requests consistent in this
// page only, without persisting an identifier outside the cookie.
let volatileClientId: string | null = null;

export function getClientId() {
  if (typeof document === "undefined") return createClientId();
  const existing = readClientCookie();
  if (existing && CLIENT_ID_PATTERN.test(existing)) {
    volatileClientId = null;
    return existing;
  }

  const next = volatileClientId ?? createClientId();
  try {
    writeClientCookie(next);
    volatileClientId = readClientCookie() === next ? null : next;
  } catch {
    // Restricted browsing contexts may throw on both reads and writes.
    volatileClientId = next;
  }
  return next;
}

export function withClientIdentity(init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.set("X-GRNScope-Client-ID", getClientId());

  return {
    ...init,
    credentials: "include",
    headers,
  };
}

// A private link is /projects/<id>#share=<token>. Browsers never send the part
// after # to a server, so the token stays out of access logs.
const shareTokens = new Map<string, string>();

export function shareLinkFor(projectId: string, token: string) {
  return `${window.location.origin}/projects/${projectId}#share=${token}`;
}

function shareTokenFor(url: string) {
  if (typeof window === "undefined") return null;
  const projectId = /\/projects\/([^/?#]+)/.exec(url)?.[1];
  if (!projectId) return null;
  if (window.location?.pathname === `/projects/${projectId}`) {
    const token = /^#share=([\w-]+)$/.exec(window.location.hash ?? "")?.[1];
    if (token) shareTokens.set(projectId, token);
  }
  return shareTokens.get(projectId) ?? null;
}

export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const request = withClientIdentity(init);
  const token = shareTokenFor(input instanceof Request ? input.url : String(input));
  if (token) (request.headers as Headers).set("X-GRNScope-Share-Token", token);
  return fetch(input, request);
}
