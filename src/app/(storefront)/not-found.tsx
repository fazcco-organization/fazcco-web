import { frameClass } from "@/components/layout/page-frame";
import { StatePanel } from "@/components/shared/states";

export default function NotFound() {
  return (
    <div className={frameClass}>
      <StatePanel icon="search" title="Page not found" action={{ href: "/products", label: "Browse skincare" }}>
        <p>The page you&apos;re looking for doesn&apos;t exist or has moved.</p>
      </StatePanel>
    </div>
  );
}
