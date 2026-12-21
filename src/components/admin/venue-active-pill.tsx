import { CircleCheck, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** 제휴 장소 표시 여부 알약(운영자 화면, JT-807). 색만으로 구분하지 않도록 아이콘과 문구가 다르다 */
export function VenueActivePill({ active, className }: { active: boolean; className?: string }) {
  const t = useTranslations("admin.venues.status");
  const Icon = active ? CircleCheck : EyeOff;
  return (
    <span
      data-testid="venue-status"
      data-active={active ? "true" : "false"}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap",
        active ? "bg-soju-100 text-soju-700" : "bg-surface-sunken text-ink",
        className,
      )}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {active ? t("active") : t("inactive")}
    </span>
  );
}
