"use client";

import DocPage, { docLink } from "./_components/DocPage";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DocPage title="Something went wrong" intro="This page could not be shown. Your projects are not affected.">
      <p className="mt-6"><button type="button" onClick={reset} className={`cursor-pointer ${docLink}`}>Try again</button></p>
    </DocPage>
  );
}
