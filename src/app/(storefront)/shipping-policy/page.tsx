import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export const metadata = legalMetadata("shipping-policy");

export default function Page() {
  return <LegalPage slug="shipping-policy" />;
}

