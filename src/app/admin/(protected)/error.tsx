"use client";

import { StatePanel } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatePanel icon="alert" tone="error" typography="sans" title="Unable to load admin view">
      <p>Something went wrong while loading this page. Please try again.</p>
      <Button className="mt-6" onClick={reset}>
        Try again
      </Button>
    </StatePanel>
  );
}
