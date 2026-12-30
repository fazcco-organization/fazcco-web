import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export function generateMetadata() {
  return legalMetadata("terms");
}

export default function Page() {
  return <LegalPage slug="terms" />;
}
