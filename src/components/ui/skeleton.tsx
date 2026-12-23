export function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`motion-safe:animate-pulse bg-ink/10 ${className}`} />;
}

export function ProductGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading products" className="grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-6 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col">
          <SkeletonBlock className="aspect-[320/290] w-full" />
          <SkeletonBlock className="mt-4 h-6 w-3/4" />
          <div className="my-3 flex justify-between gap-2">
            <SkeletonBlock className="h-4 w-16" />
            <SkeletonBlock className="h-4 w-14" />
          </div>
          <SkeletonBlock className="mt-auto h-12 w-full" />
        </div>
      ))}
    </div>
  );
}
