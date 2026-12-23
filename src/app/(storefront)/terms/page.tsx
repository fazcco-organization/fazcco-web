import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export const metadata = legalMetadata("terms");

export default function Page() {
  return <LegalPage slug="terms" />;
}

