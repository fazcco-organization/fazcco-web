import { StatePanel } from "@/components/shared/states";

export default function AdminNotFound() {
  return (
    <StatePanel
      icon="search"
      typography="sans"
      title="Admin section not found"
      action={{ href: "/admin", label: "Back to dashboard" }}
    >
      <p>The admin page you requested does not exist or has moved.</p>
    </StatePanel>
  );
}
