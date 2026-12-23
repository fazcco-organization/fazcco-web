import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export const metadata = legalMetadata("privacy-policy");

export default function Page() {
  return <LegalPage slug="privacy-policy" />;
}

