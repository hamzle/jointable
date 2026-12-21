import { Ban, CircleCheck, CircleDashed, Flag, Users, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** 모임 상태 알약(운영자 화면, JT-804). 색만으로 구분하지 않도록 상태마다 아이콘과 문구가 다르다 */
const STYLES = {
  open: { icon: CircleDashed, className: "bg-ember-100 text-ember-text" },
  confirmed: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  full: { icon: Users, className: "bg-indigo-100 text-indigo-600" },
  completed: { icon: Flag, className: "bg-surface-sunken text-ink" },
  cancelled: { icon: Ban, className: "bg-danger-100 text-danger-600" },
} satisfies Record<string, { icon: LucideIcon; className: string }>;
type TableStatus = keyof typeof STYLES;

const isTableStatus = (value: string): value is TableStatus => value in STYLES;

export function TableStatusPill({ status, className }: { status: string; className?: string }) {
  const t = useTranslations("admin.tables.status");
  const known = isTableStatus(status) ? status : "open";
  const { icon: Icon, className: tone } = STYLES[known];
  return (
    <span
      data-testid="table-status"
      data-status={status}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap", tone, className)}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {t(known)}
    </span>
  );
}
