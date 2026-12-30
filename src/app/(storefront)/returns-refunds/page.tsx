import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export function generateMetadata() {
  return legalMetadata("returns-refunds");
}

export default function Page() {
  return <LegalPage slug="returns-refunds" />;
}
