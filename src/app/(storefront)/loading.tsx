import { frameClass } from "@/components/layout/page-frame";
import { SkeletonBlock } from "@/components/ui/skeleton";

export default function StorefrontLoading() {
  return (
    <div className={`${frameClass} py-12 sm:py-20`} role="status" aria-label="Loading page">
      <SkeletonBlock className="h-4 w-32" />
      <SkeletonBlock className="mt-4 h-12 w-72 max-w-full" />
      <div className="mt-8 space-y-4">
        <SkeletonBlock className="h-5 w-full max-w-xl" />
        <SkeletonBlock className="h-5 w-full max-w-md" />
        <SkeletonBlock className="h-48 w-full" />
      </div>
    </div>
  );
}
