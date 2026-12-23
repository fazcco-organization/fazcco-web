import { frameClass } from "@/components/layout/page-frame";
import { ProductGridSkeleton, SkeletonBlock } from "@/components/ui/skeleton";

export default function ProductsLoading() {
  return (
    <div className="bg-linen">
      <div className={`${frameClass} py-12 sm:py-20`}>
        <SkeletonBlock className="h-4 w-40" />
        <SkeletonBlock className="mt-4 h-12 w-80 max-w-full" />
        <div className="mb-8 mt-7 flex gap-2">
          <SkeletonBlock className="h-11 w-28 rounded-full" />
          <SkeletonBlock className="h-11 w-32 rounded-full" />
          <SkeletonBlock className="h-11 w-28 rounded-full" />
        </div>
        <ProductGridSkeleton count={8} />
      </div>
    </div>
  );
}
