import LegalPage, { legalMetadata } from "@/features/pages/legal-page";

export function generateMetadata() {
  return legalMetadata("shipping-policy");
}

export default function Page() {
  return <LegalPage slug="shipping-policy" />;
}
