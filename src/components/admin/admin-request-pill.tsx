import { Ban, CircleCheck, Clock, Hourglass, Phone, X, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import type { RequestStatus } from "@/lib/admin/venue-requests";
import { cn } from "@/lib/utils";

/** 장소 요청 상태 알약(JT-805). 색만으로 구분하지 않도록 상태마다 아이콘과 문구가 다르다 */
const STYLES: Record<RequestStatus, { icon: LucideIcon; className: string }> = {
  new: { icon: Hourglass, className: "bg-ember-100 text-ember-text" },
  contacting: { icon: Phone, className: "bg-indigo-100 text-indigo-600" },
  approved: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  rejected: { icon: X, className: "bg-surface-sunken text-ink" },
  expired: { icon: Clock, className: "bg-surface-sunken text-ink" },
  cancelled: { icon: Ban, className: "bg-surface-sunken text-ink" },
};

export function AdminRequestPill({ status, className }: { status: RequestStatus; className?: string }) {
  const t = useTranslations("admin.requests.status");
  const { icon: Icon, className: tone } = STYLES[status];
  return (
    <span
      data-status={status}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap", tone, className)}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {t(status)}
    </span>
  );
}

/** 강조 표시(목표 시간 초과, 점포 통지 필요). 아이콘과 문구를 함께 */
export function RequestFlag({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-chip bg-danger-100 px-2.5 py-1 text-caption whitespace-nowrap text-danger-600"
      data-testid={testId}
    >
      <Clock {...ICON_PROPS} className="size-4" />
      {children}
    </span>
  );
}
