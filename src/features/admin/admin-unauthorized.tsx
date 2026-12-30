import { StatePanel } from "@/components/shared/states";

export default function AdminUnauthorized({
  title = "Access restricted",
  message = "Your administrator role does not have permission to view this section.",
}: {
  title?: string;
  message?: string;
}) {
  return (
    <StatePanel
      icon="alert"
      tone="error"
      typography="sans"
      title={title}
      action={{ href: "/admin", label: "Back to dashboard" }}
    >
      <p>{message}</p>
    </StatePanel>
  );
}
