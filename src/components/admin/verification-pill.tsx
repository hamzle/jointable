import { Ban, BadgeCheck, Clock, Hourglass, Send, X, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import type { VerificationStatus } from "@/lib/admin/social-verifications";
import { cn } from "@/lib/utils";

/** SNS 인증 요청 상태 알약(JT-806). 색만으로 구분하지 않도록 상태마다 아이콘과 문구가 다르다 */
const STYLES: Record<VerificationStatus, { icon: LucideIcon; className: string }> = {
  issued: { icon: Send, className: "bg-surface-sunken text-ink" },
  pending: { icon: Hourglass, className: "bg-ember-100 text-ember-text" },
  approved: { icon: BadgeCheck, className: "bg-soju-100 text-soju-700" },
  rejected: { icon: X, className: "bg-surface-sunken text-ink" },
  cancelled: { icon: Ban, className: "bg-surface-sunken text-ink" },
  expired: { icon: Clock, className: "bg-surface-sunken text-ink" },
};

export function VerificationPill({ status, className }: { status: VerificationStatus; className?: string }) {
  const t = useTranslations("admin.verifications.status");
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
