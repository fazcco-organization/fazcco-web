"use client";

import { frameClass } from "@/components/layout/page-frame";
import { StatePanel } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={frameClass}>
      <StatePanel icon="alert" tone="error" title="Something went wrong">
        <p>We couldn&apos;t load this page. Please try again.</p>
        <Button className="mt-6" onClick={reset}>Try again</Button>
      </StatePanel>
    </div>
  );
}
