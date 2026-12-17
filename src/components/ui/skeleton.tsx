import { cn } from "@/lib/utils";

/** 로딩 자리 표시 (05 6.7절): surface-sunken 블록, 반짝임 없음. 크기는 className으로 준다. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden data-slot="skeleton" className={cn("rounded-input bg-surface-sunken", className)} />;
}
