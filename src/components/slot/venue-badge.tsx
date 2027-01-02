import { BadgeCheck, Handshake, MapPinned, Store } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/**
 * 장소 출처 배지(05 6.7, 04 S2): slots.venue_source 값으로 고른다.
 * partner = 제휴(soju + Handshake), curated = 운영자가 점포에 확인한 비제휴(indigo + BadgeCheck),
 * store = 점포 호스트가 자기 점포에서 연 모임(sunken + Store, D-21b),
 * user_added = 개인 호스트가 직접 입력한 장소(sunken + MapPinned, "Not a partner place", JT-313).
 * 그 밖의 값(공공 장소 등)은 배지를 그리지 않는다. 사실만 쓰고 "안전" 같은 표현은 쓰지 않는다.
 */
const STYLES = {
  partner: { icon: Handshake, className: "bg-soju-100 text-soju-700" },
  curated: { icon: BadgeCheck, className: "bg-indigo-100 text-indigo-600" },
  store: { icon: Store, className: "bg-surface-sunken text-ink" },
  user_added: { icon: MapPinned, className: "bg-surface-sunken text-ink" },
} as const;

export function VenueBadge({ source, className }: { source: string | null | undefined; className?: string }) {
  const t = useTranslations("badges.venue");
  if (source !== "partner" && source !== "curated" && source !== "store" && source !== "user_added") return null;
  const { icon: Icon, className: tone } = STYLES[source];
  return (
    <span
      data-slot="venue-badge"
      data-source={source}
      className={cn("inline-flex items-center gap-1 rounded-chip px-2 py-0.5 text-caption", tone, className)}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {t(source)}
    </span>
  );
}
