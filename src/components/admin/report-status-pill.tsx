import { Ban, CircleCheck, Hourglass, Search, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import type { ReportStatus } from "@/lib/admin/reports";
import { cn } from "@/lib/utils";

/** 신고 상태 알약(JT-802). 색만으로 구분하지 않도록 상태마다 아이콘과 문구가 다르다 */
const STYLES: Record<ReportStatus, { icon: LucideIcon; className: string }> = {
  new: { icon: Hourglass, className: "bg-ember-100 text-ember-text" },
  reviewing: { icon: Search, className: "bg-indigo-100 text-indigo-600" },
  resolved: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  dismissed: { icon: Ban, className: "bg-surface-sunken text-ink" },
};

export function ReportStatusPill({ status, className }: { status: ReportStatus; className?: string }) {
  const t = useTranslations("admin.reports.status");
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
