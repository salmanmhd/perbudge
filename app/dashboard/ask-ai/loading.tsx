import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto flex h-[70dvh] w-full max-w-[1100px] flex-col gap-4 p-4 md:p-6">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-20 w-3/4 rounded-3xl" />
      <Skeleton className="mt-auto h-12 w-full rounded-full" />
    </div>
  );
}
