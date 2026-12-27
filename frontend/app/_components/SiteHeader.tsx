"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { ContactSupportContext } from "../ContactSupportModal";

const ContactSupportModal = dynamic(() => import("../ContactSupportModal"), {
  ssr: false,
});

export default function SiteHeader() {
  const [isContactOpen, setIsContactOpen] = useState(false);
  const [contactContext, setContactContext] = useState<ContactSupportContext>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuToggle.current?.focus();
    }
    const desktop = window.matchMedia("(min-width: 48rem)");
    const close = () => setMenuOpen(false);
    desktop.addEventListener("change", close);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      desktop.removeEventListener("change", close);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  const pathname = usePathname();
  const isWorkspaceDetail =
    pathname.startsWith("/projects/") && pathname !== "/projects";
  const navItems = [
    { href: "/", label: "Home", active: pathname === "/" },
    { href: "/projects", label: "Projects", active: pathname === "/projects" || pathname.startsWith("/projects/") },
    { href: "/algorithms", label: "Algorithms", active: pathname.startsWith("/algorithms") },
    { href: "/help", label: "Help", active: pathname === "/help" },
    { href: "/about", label: "About", active: pathname === "/about" || pathname === "/privacy" },
  ];

  useEffect(() => {
    function handleOpenContact(event: Event) {
      const detail =
        event instanceof CustomEvent && typeof event.detail === "object" && event.detail
          ? (event.detail as ContactSupportContext)
          : {};

      setContactContext(detail);
      setIsContactOpen(true);
    }

    window.addEventListener("grnscope:open-contact", handleOpenContact);
    return () => window.removeEventListener("grnscope:open-contact", handleOpenContact);
  }, []);

  function openContactModal() {
    if (menuOpen) menuToggle.current?.focus();
    setMenuOpen(false);
    setContactContext({
      pageUrl: typeof window !== "undefined" ? window.location.href : undefined,
    });
    setIsContactOpen(true);
  }

  return (
    <>
      <header ref={header} className="sticky top-0 z-[60] border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div
          className={`mx-auto flex h-[var(--grnscope-header-height)] w-full items-center ${
            isWorkspaceDetail
              ? "max-w-[2400px] px-5 sm:px-6 lg:px-10"
              : "site-width"
          }`}
        >
          <Link
            href="/"
            onClick={() => setMenuOpen(false)}
            className="flex shrink-0 items-center gap-2.5 rounded-lg"
            aria-label="Go to GRNScope home page"
          >
            <svg viewBox="4 8 56 50" className="h-8 w-9" aria-hidden="true">
              <g stroke="#213f54" strokeWidth="2.6" strokeLinecap="round" opacity="0.55">
                <path d="M20.5 20.5C24.5 22 28.1 25 30.5 27" />
                <path d="M36.4 27.3C40.2 24.2 43.5 21.5 46.7 19.4" />
                <path d="M35.4 32.1C38.3 35.8 40.7 39.4 42.3 43" />
                <path d="M30.3 32.2C26.4 36.2 23.2 39.9 19.9 43.4" />
              </g>
              <path d="M15.5 11.5 22.5 18.5 15.5 25.5 8.5 18.5Z" fill="#2fb3a5" />
              <circle cx="33" cy="29.5" r="4.5" fill="#213f54" />
              <circle cx="50.5" cy="17" r="6" fill="#213f54" />
              <circle cx="44.5" cy="47.5" r="6.5" fill="#213f54" />
              <circle cx="17" cy="47" r="4.75" fill="#2fb3a5" />
            </svg>
            <span className="text-[1.34rem] font-bold leading-none tracking-[-0.045em] text-ink">
              GRNScope
            </span>
          </Link>
          <button
            ref={menuToggle}
            type="button"
            className="ml-auto -mr-2 grid size-11 place-items-center rounded-lg text-ink hover:bg-brand-tint md:hidden"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            onClick={() => setMenuOpen(open => !open)}
          >
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d={menuOpen ? "M5 5l14 14M19 5 5 19" : "M3 6h18M3 12h18M3 18h18"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
          <nav
            id="site-nav"
            aria-label="Main navigation"
            className={`${menuOpen ? "grid animate-modal-panel" : "hidden"} absolute inset-x-0 top-full gap-1 max-md:max-h-[calc(100dvh-var(--grnscope-header-height))] max-md:overflow-y-auto border-y border-slate-200 bg-white p-3 text-sm font-semibold text-slate-600 shadow-lg shadow-ink/5 md:static md:ml-auto md:flex md:h-full md:items-center md:gap-7 md:border-0 md:bg-transparent md:p-0 md:shadow-none lg:gap-9`}
          >
            {navItems.map(({ href, label, active }) => (
              <Link
                key={href}
                href={href}
                prefetch={href === "/help" ? false : null}
                onClick={() => setMenuOpen(false)}
                aria-current={pathname === href ? "page" : active ? "location" : undefined}
                className={`relative flex h-11 items-center rounded-lg px-4 transition-colors hover:text-brand md:h-full md:px-0 md:focus-visible:-outline-offset-4 ${
                  active ? "text-brand max-md:bg-brand-soft md:after:absolute md:after:inset-x-0 md:after:bottom-0 md:after:h-[3px] md:after:rounded-t-full md:after:bg-brand" : "max-md:hover:bg-slate-50"
                }`}
              >
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={openContactModal}
              className="flex h-11 items-center gap-2 rounded-lg px-4 transition-colors hover:border-brand/40 hover:text-brand md:h-9 md:border md:border-slate-200 md:px-3"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x="2.5" y="4.5" width="19" height="15" rx="3" />
                <path d="m3.5 6 8.5 6.5L20.5 6" />
              </svg>
              Contact us
            </button>
          </nav>
        </div>
      </header>
      {isContactOpen ? (
        <ContactSupportModal
          open={isContactOpen}
          context={contactContext}
          onClose={() => setIsContactOpen(false)}
        />
      ) : null}
    </>
  );
}
