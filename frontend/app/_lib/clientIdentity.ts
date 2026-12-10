"use client";

const CLIENT_COOKIE_NAME = "grnscope_client_id";
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

function createClientId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readCookie(name: string) {
  if (typeof document === "undefined") return null;

  const prefix = `${name}=`;
  const value = document.cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix));

  try {
    return value ? decodeURIComponent(value.slice(prefix.length)) : null;
  } catch {
    return null;
  }
}

function writeCookie(name: string, value: string, remember: boolean) {
  if (typeof document === "undefined") return;

  document.cookie = [
    `${name}=${encodeURIComponent(value)}`,
    ...(remember ? ["Max-Age=31536000"] : []),
    ...(document.location?.protocol === "https:" ? ["Secure"] : []),
    "Path=/",
    "SameSite=Lax",
  ].join("; ");
}

export function getAccessPreference() {
  const choice = readCookie("grnscope_project_access");
  return choice === "remember" || choice === "session" ? choice : null;
}

export function setAccessPreference(choice: "remember" | "session") {
  const id = getClientId();
  const remember = choice === "remember";
  writeCookie("grnscope_project_access", choice, remember);
  writeCookie(CLIENT_COOKIE_NAME, id, remember);
  window.dispatchEvent(new Event("grnscope:access-preference"));
}

// Some browsers silently discard writes. Keep requests consistent in this
// page only, without persisting an identifier outside the cookie.
let volatileClientId: string | null = null;

export function getClientId() {
  if (typeof document === "undefined") return createClientId();
  const existing = readCookie(CLIENT_COOKIE_NAME);
  if (existing && CLIENT_ID_PATTERN.test(existing)) {
    volatileClientId = null;
    return existing;
  }

  const next = volatileClientId ?? createClientId();
  writeCookie(CLIENT_COOKIE_NAME, next, getAccessPreference() === "remember");
  volatileClientId = readCookie(CLIENT_COOKIE_NAME) === next ? null : next;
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

export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  return fetch(input, withClientIdentity(init));
}
