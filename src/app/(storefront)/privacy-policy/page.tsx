import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export function generateMetadata() {
  return legalMetadata("privacy-policy");
}

export default function Page() {
  return <LegalPage slug="privacy-policy" />;
}
