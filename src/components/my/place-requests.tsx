import { MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { RequestStatusPill } from "@/components/ui/request-status-pill";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE } from "@/lib/i18n/routing";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { timeLeft } from "@/lib/venue-request/format";
import type { MyRequest } from "@/lib/venue-request/mine";
import { CancelRequestButton } from "./cancel-request-button";

/**
 * My 상단 "Place requests"(04 S4b 요청 상태 표, JT-702). 상태별 표시와 행동:
 * - new·contacting: 상태 + "Cancel request"
 * - approved(미사용): 장소, 승인 시간대, 최대 인원, "Host before" + 남은 시간, "Host a table here"(개설로), "Cancel request"
 * - used: "Table created" + 만든 모임으로
 * - rejected: 사유 문구 + 가까운 제휴 장소 대안 + "Browse partner places"
 * - expired·cancelled: 상태만
 */
export async function PlaceRequests({
  requests,
  failed,
  now,
  locale,
}: {
  requests: MyRequest[];
  /** 조회 실패. 일정은 그대로 보이고 이 영역만 안내한다 */
  failed: boolean;
  now: Date;
  locale: string;
}) {
  if (!failed && !requests.length) return null;
  const t = await getTranslations("placeRequests");
  const tCard = await getTranslations("slotCard");
  const tDetail = await getTranslations("slotDetail");

  const when = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return `${label.kind === "date" ? label.text : tCard(label.kind)} ${timeLabel(date, locale)}`;
  };
  const range = (start: string, end: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: TIME_ZONE,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatRange(new Date(start), new Date(end));

  return (
    <section aria-labelledby="my-requests-title" className="flex flex-col gap-3" data-testid="place-requests">
      <h2 id="my-requests-title" className="text-title text-ink">
        {t("title")}
      </h2>
      {failed ? (
        <p role="alert" className="text-body-sm text-destructive">
          {t("error")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {requests.map((r) => {
            const left = r.state === "approved" && r.approvedEnd ? timeLeft(new Date(r.approvedEnd), now) : null;
            return (
              <li
                key={r.id}
                className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
                data-testid="request-card"
                data-state={r.state}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body text-ink">{r.placeName}</span>
                    <span className="text-body-sm text-muted-foreground tabular-nums">
                      {t("requested", { when: when(new Date(r.desiredStart)), count: r.partySize })}
                    </span>
                  </div>
                  <RequestStatusPill state={r.state} group={r.group} />
                </div>

                {r.state === "approved" && r.approvedStart && r.approvedEnd ? (
                  <div className="flex flex-col gap-1 rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="request-approved">
                    <p>
                      {t("approved", {
                        venue: r.venueName ?? r.placeName,
                        window: range(r.approvedStart, r.approvedEnd),
                        count: r.approvedPartyMax ?? r.partySize,
                      })}
                    </p>
                    <p className="tabular-nums">
                      {t("hostBefore", { time: when(new Date(r.approvedEnd)) })}
                      {left ? <span className="text-muted-foreground"> ({t(left.key, left.values)})</span> : null}
                    </p>
                  </div>
                ) : null}

                {r.state === "rejected" && r.rejectReason ? (
                  <div className="flex flex-col gap-2" data-testid="request-rejected">
                    <p className="text-body-sm text-ink">{t(`reasons.${r.rejectReason}`)}</p>
                    {r.alternatives.length ? (
                      <div className="flex flex-col gap-1">
                        <p className="text-label text-muted-foreground">{t("alternatives")}</p>
                        <ul className="flex flex-col gap-1">
                          {r.alternatives.map((v) => (
                            <li key={v.id} className="flex flex-wrap items-center gap-x-2 text-body-sm text-ink">
                              {v.name}
                              {v.walkMinutes !== null || v.areaLabel ? (
                                <span className="inline-flex items-center gap-1 text-muted-foreground">
                                  <MapPin {...ICON_PROPS} className="size-4 shrink-0" />
                                  {v.walkMinutes !== null ? tDetail("walk", { minutes: v.walkMinutes }) : v.areaLabel}
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {r.state === "approved" ? (
                  <div className="flex flex-col gap-2">
                    <Button asChild className="w-full">
                      <Link href={{ pathname: "/slots/new", query: { request: r.id } }}>{t("hostHere", { group: r.group })}</Link>
                    </Button>
                    <div className="flex justify-end">
                      <CancelRequestButton requestId={r.id} placeName={r.placeName} approved />
                    </div>
                  </div>
                ) : r.state === "new" || r.state === "contacting" ? (
                  <div className="flex justify-end">
                    <CancelRequestButton requestId={r.id} placeName={r.placeName} approved={false} />
                  </div>
                ) : r.state === "used" && r.slotId ? (
                  <Button asChild variant="secondary" className="w-full">
                    <Link href={`/slots/${r.slotId}`}>{t("openSlot", { group: r.group })}</Link>
                  </Button>
                ) : r.state === "rejected" ? (
                  <Button asChild variant="secondary" className="w-full">
                    <Link href="/slots/new">{t("browse")}</Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
