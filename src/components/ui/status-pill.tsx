import { CircleAlert, CircleCheck, Lock, UserPlus, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { ICON_PROPS } from "./icon";

/**
 * 모임 상태 알약 (05 6.3절). 색만으로 구분하지 않도록 상태마다 아이콘과 문구가 다르다.
 * open은 확정까지 필요한 인원(needed)을 문구에 넣는다.
 */
export type PillStatus = "open" | "confirmed" | "full" | "cancelled";

const STYLES: Record<PillStatus, { icon: LucideIcon; className: string }> = {
  open: { icon: UserPlus, className: "bg-ember-100 text-ember-text" },
  confirmed: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  full: { icon: Lock, className: "bg-surface-sunken text-ink" },
  cancelled: { icon: CircleAlert, className: "bg-danger-100 text-danger-600" },
};

export function StatusPill({
  status,
  needed = 0,
  className,
}: {
  status: PillStatus;
  needed?: number;
  className?: string;
}) {
  const t = useTranslations("statusPill");
  const { icon: Icon, className: tone } = STYLES[status];
  return (
    <span
      data-status={status}
      className={cn("inline-flex items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap", tone, className)}
    >
      <Icon {...ICON_PROPS} className="size-4" data-icon={Icon.displayName} />
      {status === "open" ? t("open", { count: needed }) : t(status)}
    </span>
  );
}
