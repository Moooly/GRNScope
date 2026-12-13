"use client";

import StatusPage, { statusLink } from "./_components/StatusPage";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <StatusPage title="Something went wrong" intro="This page could not be shown. Your projects are not affected.">
      <p className="mt-6"><button type="button" onClick={reset} className={`cursor-pointer ${statusLink}`}>Try again</button></p>
    </StatusPage>
  );
}
