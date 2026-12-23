import { frameClass } from "@/components/layout/page-frame";
import { SkeletonBlock } from "@/components/ui/skeleton";

export default function ProductDetailLoading() {
  return (
    <div className={`${frameClass} pb-20 pt-10 sm:pb-28`} role="status" aria-label="Loading product">
      <div className="grid items-start gap-8 md:grid-cols-2 lg:gap-20">
        <SkeletonBlock className="aspect-[320/290] w-full" />
        <div className="space-y-4">
          <SkeletonBlock className="h-4 w-36" />
          <SkeletonBlock className="h-12 w-3/4" />
          <SkeletonBlock className="h-7 w-28" />
          <SkeletonBlock className="h-12 w-56" />
          <SkeletonBlock className="h-20 w-full max-w-md" />
        </div>
      </div>
    </div>
  );
}
