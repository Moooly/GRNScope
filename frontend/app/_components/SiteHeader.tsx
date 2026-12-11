"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { ContactSupportContext } from "../ContactSupportModal";

const ContactSupportModal = dynamic(() => import("../ContactSupportModal"), {
  ssr: false,
});

const navClassName =
  "rounded-full px-1.5 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/20 sm:px-4 sm:text-sm";

export default function SiteHeader() {
  const [isContactOpen, setIsContactOpen] = useState(false);
  const [contactContext, setContactContext] = useState<ContactSupportContext>({});
  const pathname = usePathname();
  const isWorkspaceDetail =
    pathname.startsWith("/projects/") && pathname !== "/projects";
  const navItems = [
    { href: "/", label: "Home", active: pathname === "/" },
    { href: "/projects", label: "Projects", active: pathname === "/projects" || pathname.startsWith("/projects/") },
    { href: "/algorithms", label: "Algorithms", active: pathname.startsWith("/algorithms") },
    { href: "/help", label: "Help", active: pathname === "/help" },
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
    setContactContext({
      pageUrl: typeof window !== "undefined" ? window.location.href : undefined,
    });
    setIsContactOpen(true);
  }

  return (
    <>
      <header className="sticky top-0 z-[60] border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div
          className={`mx-auto flex h-[var(--grnscope-header-height)] w-full items-center ${
            isWorkspaceDetail
              ? "max-w-[2400px] px-5 sm:px-6 lg:px-10"
              : "max-w-[1180px] px-6 lg:px-10"
          }`}
        >
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-[#1b75a6]/20"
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
            <span className="hidden text-[1.375rem] font-semibold leading-none tracking-[-0.03em] text-[#213f54] sm:block">
              GRNScope
            </span>
          </Link>
          <nav className="ml-auto flex items-center gap-0.5 sm:gap-1" aria-label="Main navigation">
            {navItems.map(({ href, label, active }) => (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`${navClassName} ${
                  active ? "bg-[#eef6fb] text-[#1b75a6]" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {label}
              </Link>
            ))}
            <button
              type="button"
              onClick={openContactModal}
              className={`${navClassName} text-slate-600 hover:bg-slate-100 hover:text-slate-900`}
            >
              <span className="sm:hidden">Contact</span>
              <span className="hidden sm:inline">Contact us</span>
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
