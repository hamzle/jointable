import { Ban, CircleCheck, Clock, Hourglass, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import type { RequestState } from "@/lib/venue-request/format";
import { ICON_PROPS } from "./icon";

/**
 * 장소 요청 상태 알약(05 6절 RequestStatusPill). 대기·확인 중은 ember-100(확인 중은 Clock 아이콘),
 * 승인·사용됨은 soju-100, 불가·만료·취소는 surface-sunken + Ban. 색만으로 구분하지 않도록 아이콘과 문구가 다르다.
 */
const STYLES: Record<RequestState, { icon: LucideIcon; className: string }> = {
  new: { icon: Hourglass, className: "bg-ember-100 text-ember-text" },
  contacting: { icon: Clock, className: "bg-ember-100 text-ember-text" },
  approved: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  used: { icon: CircleCheck, className: "bg-soju-100 text-soju-700" },
  rejected: { icon: Ban, className: "bg-surface-sunken text-ink" },
  expired: { icon: Ban, className: "bg-surface-sunken text-ink" },
  cancelled: { icon: Ban, className: "bg-surface-sunken text-ink" },
};

export function RequestStatusPill({ state, group, className }: { state: RequestState; group: string; className?: string }) {
  const t = useTranslations("placeRequests.status");
  const { icon: Icon, className: tone } = STYLES[state];
  return (
    <span
      data-state={state}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap", tone, className)}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {t(state, { group })}
    </span>
  );
}
