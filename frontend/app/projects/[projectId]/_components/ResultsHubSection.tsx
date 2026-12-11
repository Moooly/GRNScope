"use client";

import { useRef, type ReactNode } from "react";
import { useScrollReveal } from "./scrollReveal";
import "./resultsMotion.css";

type ResultsHubSectionProps = {
  children: ReactNode;
};

export default function ResultsHubSection({
  children,
}: ResultsHubSectionProps) {
  const results = useRef<HTMLDivElement>(null);
  useScrollReveal(results);
  return (
    <div ref={results} className="grn-results mt-6 text-slate-900">
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}
