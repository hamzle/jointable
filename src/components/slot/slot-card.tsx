import { MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type * as React from "react";

import { ICON_PROPS } from "@/components/ui/icon";
import { StatusPill, type PillStatus } from "@/components/ui/status-pill";
import { Link } from "@/lib/i18n/navigation";
import { meterState } from "@/lib/slot/meter";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";
import { ProfileChip, type ProfileChipProps } from "./profile-chip";
import { TableMeter, type MeterParticipant } from "./table-meter";
import { TrustBadge } from "./trust-badge";
import { VenueBadge } from "./venue-badge";
import { WomenOnlyTag } from "./women-only-tag";

/**
 * 모임 카드(05 6.2, 04 S2). 순서: 시각 + 날짜 / 상태 → 제목 → 장소 줄 → TableMeter → 호스트 → 태그 → 행동 버튼.
 * 카드 전체가 상세(/slots/[id]) 링크이고, 배지와 행동 버튼은 따로 포커스를 받는다.
 * 행동 버튼의 상태 규칙은 JT-206에서 정한다. 여기서는 action으로 받는다.
 */
export type SlotCardData = {
  id: string;
  startTime: string;
  /** 종료 시각. 있으면 내 일정과의 겹침을 미리 감지한다(카드 행동 버튼) */
  endTime?: string;
  status: string;
  title: string;
  /** 활동 그룹(activity_categories.group_code) */
  group: string;
  /** 장소를 읽지 못하면 null(G19: 승인되지 않은 장소는 RLS로 안 보인다) */
  venue: { name: string; areaLabel: string | null } | null;
  venueSource: string;
  /** 숙소 컨텍스트가 있고 venue_walk_times에 값이 있을 때만 */
  walkMinutes: number | null;
  meetingPoint: string | null;
  joined: number;
  min: number;
  max: number;
  participants?: MeterParticipant[];
  host: ProfileChipProps & { snsVerified?: boolean; idVerified?: boolean };
  womenOnly: boolean;
  benefit?: string | null;
  /** ISO 639-1 대문자(EN, KO ...) */
  mainLanguage?: string | null;
};

const PILL_STATUSES: readonly string[] = ["open", "confirmed", "full", "cancelled"];
const TAG_CLASS = "inline-flex items-center rounded-chip bg-surface-sunken px-2 py-0.5 text-caption text-ink";

export function SlotCard({
  slot,
  now,
  action,
  className,
}: {
  slot: SlotCardData;
  /** 날짜 라벨 기준 시각(오늘·내일 판단) */
  now: Date;
  action?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations("slotCard");
  const locale = useLocale();
  const start = new Date(slot.startTime);
  const day = dayLabel(start, now, locale);
  const { needed } = meterState(slot);
  const titleId = `slot-${slot.id}-title`;
  const languageName = slot.mainLanguage
    ? new Intl.DisplayNames([locale, "en"], { type: "language", fallback: "code" }).of(slot.mainLanguage.toLowerCase())
    : null;

  const place = (() => {
    if (!slot.venue) return t("venueUnavailable");
    if (slot.walkMinutes !== null) return t("walk", { venue: slot.venue.name, minutes: slot.walkMinutes });
    if (slot.meetingPoint) return t("meetingPoint", { venue: slot.venue.name, point: slot.meetingPoint });
    return slot.venue.areaLabel ? t("inArea", { venue: slot.venue.name, area: slot.venue.areaLabel }) : slot.venue.name;
  })();

  return (
    <article
      aria-labelledby={titleId}
      data-slot="slot-card"
      className={cn(
        "relative flex flex-col gap-3 rounded-card border border-border bg-surface p-4",
        // 카드 링크에 포커스가 오면 카드 테두리에 포커스 링
        "has-[[data-card-link]:focus-visible]:outline-2 has-[[data-card-link]:focus-visible]:outline-offset-2 has-[[data-card-link]:focus-visible]:outline-(--jt-focus)",
        className,
      )}
    >
      {/* 200% 글꼴 확대에서 상태 알약이 다음 줄로 내려가게 한다(가로 스크롤 방지) */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="flex flex-col">
          <time dateTime={slot.startTime} className="text-time text-ink">
            {timeLabel(start, locale)}
          </time>
          <span className="text-label text-muted-foreground" data-testid="day-label">
            {day.kind === "date" ? day.text : t(day.kind)}
          </span>
        </p>
        {PILL_STATUSES.includes(slot.status) ? (
          <StatusPill status={slot.status as PillStatus} needed={needed} />
        ) : null}
      </div>

      <h3 id={titleId} className="line-clamp-2 text-title text-ink">
        {/* 링크가 카드 전체를 덮는다(::after). 따로 눌리는 요소는 relative z-10으로 위에 둔다 */}
        <Link
          href={`/slots/${slot.id}`}
          data-card-link
          className="outline-none after:absolute after:inset-0 after:rounded-card after:content-['']"
        >
          {slot.title}
        </Link>
      </h3>

      <p className="flex items-start gap-1.5 text-body-sm text-muted-foreground" data-testid="place">
        <MapPin {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
        {place}
      </p>

      <TableMeter
        joined={slot.joined}
        min={slot.min}
        max={slot.max}
        participants={slot.participants}
        group={slot.group}
      />

      <div className="relative z-10 flex flex-wrap items-center gap-x-2 self-start">
        <ProfileChip {...slot.host} />
        {slot.host.snsVerified ? <TrustBadge kind="account" /> : null}
        {slot.host.idVerified ? <TrustBadge kind="id" /> : null}
        {!slot.host.snsVerified && !slot.host.idVerified ? <TrustBadge kind="unverified" /> : null}
      </div>

      {slot.womenOnly || slot.benefit || languageName || slot.venueSource ? (
        <div className="flex flex-wrap gap-2" data-testid="tags">
          <VenueBadge source={slot.venueSource} />
          {slot.womenOnly ? <WomenOnlyTag /> : null}
          {slot.benefit ? <span className={TAG_CLASS}>{slot.benefit}</span> : null}
          {languageName ? <span className={TAG_CLASS}>{languageName}</span> : null}
        </div>
      ) : null}

      {action ? <div className="relative z-10">{action}</div> : null}
    </article>
  );
}
