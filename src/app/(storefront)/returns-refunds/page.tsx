import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export const metadata = legalMetadata("returns-refunds");

export default function Page() {
  return <LegalPage slug="returns-refunds" />;
}

