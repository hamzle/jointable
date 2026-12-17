import type { LucideIcon } from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";
import { ICON_PROPS } from "./icon";

/** 빈 상태 (05 6.7절): 가운데 정렬, 선 아이콘 + 한 문장(+ 보조 문장) + 다음 행동 버튼. 일러스트 없음. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-4 py-12 text-center", className)}>
      <Icon {...ICON_PROPS} className="size-10 text-muted-foreground" />
      <p className="mt-4 text-body text-ink">{title}</p>
      {description ? <p className="mt-1 text-body-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
