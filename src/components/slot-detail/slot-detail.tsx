import { ExternalLink, Gift, MapPin, SearchX } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import type * as React from "react";

import { ProfileChip } from "@/components/slot/profile-chip";
import { TrustBadge } from "@/components/slot/trust-badge";
import { hostTrustKinds } from "@/lib/trust/kinds";
import { VenueBadge } from "@/components/slot/venue-badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ICON_PROPS } from "@/components/ui/icon";
import { resolveFeedContext } from "@/lib/entry/resolve";
import { loadFeedViewer } from "@/lib/feed/viewer";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { loadSlotDetail, SlotDetailError, type DetailMember, type SlotDetail as Detail } from "@/lib/slot/detail";
import { loadSlotSocial, type SlotSocial } from "@/lib/slot/social";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { mapsSearchUrl } from "@/lib/slot/free-place";
import { createClient } from "@/lib/supabase/server";
import { DetailError } from "./detail-error";
import { DetailLiveProvider, LiveAction, LiveMeter, LiveStatusRow } from "./detail-live";
import { BackButton, DetailMenu } from "./detail-menu";
import { ShareToggle } from "./share-toggle";
import { MemberReport } from "./member-report";
import { MemberAccounts } from "./social-accounts";
import { log } from "@/lib/log";

/**
 * 모임 상세(04 S3). 타인 정보는 slot_roster만 쓴다(users 직접 조회 금지).
 * 실시간 부분(상태, 미터, 하단 버튼)은 DetailLiveProvider가 slots 구독으로 갱신한다.
 * SNS 영역(get_slot_social_links 결과만)과 공개 토글은 JT-211, 나가기는 JT-210, 신고 시트는 JT-602(⋯ 메뉴와 참가자 행).
 */
export async function SlotDetail({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const supabase = await createClient();
  const now = new Date();
  const t = await getTranslations({ locale, namespace: "slotDetail" });

  let detail: Detail | null;
  let viewer: Awaited<ReturnType<typeof loadFeedViewer>>;
  let social: SlotSocial;
  try {
    const context = await resolveFeedContext(supabase);
    [detail, viewer] = await Promise.all([
      loadSlotDetail(supabase, { id, locale, context }),
      loadFeedViewer(supabase, now),
    ]);
    social = detail ? await loadSlotSocial(supabase, detail.id) : { accounts: {}, hasLink: false };
  } catch (error) {
    if (error instanceof SlotDetailError) log.error("slot", "detail load failed", { step: error.step, code: error.code });
    else log.error("slot", "detail load failed");
    return (
      <Shell>
        <DetailError />
      </Shell>
    );
  }

  if (!detail) {
    return (
      <Shell>
        <EmptyState
          icon={SearchX}
          title={t("notFoundTitle", { group: "dining" })}
          description={t("notFoundBody")}
          action={
            <Button asChild variant="secondary">
              <Link href="/">{t("browse")}</Link>
            </Button>
          }
        />
      </Shell>
    );
  }

  // 참가자 행의 신고 버튼: 로그인 사용자에게, 본인 행 제외(표시용. 쓰기 권한은 RLS가 정한다)
  const { data: claims } = await supabase.auth.getClaims();
  const viewerId = claims?.claims.sub ?? null;
  return <DetailBody detail={detail} viewer={viewer} viewerId={viewerId} social={social} now={now} locale={locale} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <BackButton />
      </div>
      {children}
    </div>
  );
}

async function DetailBody({
  detail,
  viewer,
  viewerId,
  social,
  now,
  locale,
}: {
  detail: Detail;
  viewer: Awaited<ReturnType<typeof loadFeedViewer>>;
  viewerId: string | null;
  social: SlotSocial;
  now: Date;
  locale: Locale;
}) {
  const t = await getTranslations({ locale, namespace: "slotDetail" });
  const tCard = await getTranslations({ locale, namespace: "slotCard" });
  const start = new Date(detail.startTime);
  const end = new Date(detail.endTime);
  const cancelBy = new Date(detail.cancelDeadline);
  const day = dayLabel(start, now, locale);
  const dayText = day.kind === "date" ? day.text : tCard(day.kind);
  const cancelDay = dayLabel(cancelBy, now, locale);
  const sameDay = cancelDay.kind === day.kind && (cancelDay.kind !== "date" || day.kind !== "date" || cancelDay.text === day.text);
  const cancelWhen = sameDay
    ? timeLabel(cancelBy, locale)
    : `${cancelDay.kind === "date" ? cancelDay.text : tCard(cancelDay.kind)} ${timeLabel(cancelBy, locale)}`;
  const languageName = detail.mainLanguage
    ? new Intl.DisplayNames([locale, "en"], { type: "language", fallback: "code" }).of(detail.mainLanguage.toLowerCase())
    : null;
  const host = detail.members.find((m) => m.role === "host");
  const guests = detail.members.filter((m) => m.role === "guest");
  const group = detail.group;
  const memberProps = { accounts: social.accounts, stores: social.stores, group, someone: t("accounts.someone"), slotId: detail.id, viewerId };

  return (
    <DetailLiveProvider
      viewer={viewer}
      social={{ hasLink: social.hasLink, started: start.getTime() <= now.getTime() }}
      slot={{
        id: detail.id,
        status: detail.status,
        joined: detail.joined,
        min: detail.min,
        max: detail.max,
        group,
        womenOnly: detail.womenOnly,
        startTime: detail.startTime,
        endTime: detail.endTime,
        cancelDeadline: detail.cancelDeadline,
        participants: detail.members.map((m) => ({
          initial: m.firstName?.trim().charAt(0).toUpperCase() || "?",
          isHost: m.role === "host",
        })),
      }}
    >
      <article aria-labelledby="slot-title" className="flex flex-col gap-5 pb-28" data-testid="slot-detail">
        <div className="flex items-center justify-between">
          <BackButton />
          <DetailMenu slotId={detail.id} group={group} />
        </div>

        <header className="flex flex-col gap-2">
          <p className="text-time text-ink" data-testid="time-range">
            <time dateTime={detail.startTime}>
              {t("timeRange", { start: timeLabel(start, locale), end: timeLabel(end, locale) })}
            </time>
          </p>
          <span className="text-label text-muted-foreground" data-testid="day-label">
            {dayText}
          </span>
          <h1 id="slot-title" className="text-title text-ink">
            {detail.title}
          </h1>
          <LiveStatusRow />
        </header>

        <LiveMeter />

        {detail.description ? <p className="text-body whitespace-pre-line text-ink">{detail.description}</p> : null}

        <section aria-labelledby="place-title" className="flex flex-col gap-2 border-t border-border pt-4">
          <h2 id="place-title" className="text-label text-muted-foreground">
            {t("place")}
          </h2>
          {detail.venue ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-body text-ink">{detail.venue.name}</p>
                {detail.venue.officialUrl ? (
                  <a
                    href={detail.venue.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t("officialPageLabel", { venue: detail.venue.name })}
                    className="inline-flex min-h-11 items-center gap-1 text-label text-indigo-600 underline-offset-4 hover:underline"
                  >
                    {t("officialPage")}
                    <ExternalLink {...ICON_PROPS} className="size-4" />
                  </a>
                ) : null}
              </div>
              <p className="flex items-start gap-1.5 text-body-sm text-muted-foreground" data-testid="detail-place">
                <MapPin {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
                <span>
                  {detail.walkMinutes !== null
                    ? t("walk", { minutes: detail.walkMinutes })
                    : [detail.venue.areaLabel, detail.venue.placeAddress ?? detail.venue.address].filter(Boolean).join(", ")}
                </span>
              </p>
              {detail.venue.placeAddress ? (
                <a
                  href={mapsSearchUrl(detail.venue.placeAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("openMapLabel", { place: detail.venue.name })}
                  className="inline-flex min-h-11 items-center gap-1 self-start text-label text-indigo-600 underline-offset-4 hover:underline"
                  data-testid="place-map-link"
                >
                  {t("openMap")}
                  <ExternalLink {...ICON_PROPS} className="size-4" />
                </a>
              ) : null}
            </>
          ) : (
            <p className="text-body-sm text-muted-foreground">{tCard("venueUnavailable")}</p>
          )}
          {detail.meetingPoint ? (
            <p className="text-body-sm text-ink">{t("meetingPoint", { point: detail.meetingPoint })}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <VenueBadge source={detail.venueSource} />
          </div>
          {detail.venueSource === "user_added" ? (
            <div className="flex flex-col gap-1 rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="free-place-note">
              <p>{t("freePlace")}</p>
              {!viewerId ? <p className="text-muted-foreground">{t("signInAddress")}</p> : null}
              <p className="text-muted-foreground">{t("noBenefit")}</p>
            </div>
          ) : detail.venueSource === "curated" ? (
            <div className="flex flex-col gap-1 rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="not-partner">
              <p>{t("notPartner")}</p>
              <p className="text-muted-foreground">{t("noBenefit")}</p>
            </div>
          ) : detail.benefit ? (
            <div className="flex items-start gap-2 rounded-card bg-surface-sunken p-3" data-testid="benefit">
              <Gift {...ICON_PROPS} className="mt-0.5 size-4 shrink-0 text-soju-700" />
              <p className="flex flex-col text-body-sm">
                <span className="text-ink">{detail.benefit.text}</span>
                <span className="text-muted-foreground">{t("benefitUnlock", { count: detail.benefit.minCheckedIn })}</span>
              </p>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="details-title" className="border-t border-border pt-4">
          <h2 id="details-title" className="sr-only">
            {t("details")}
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-sm">
            {languageName ? (
              <>
                <dt className="text-muted-foreground">{t("language")}</dt>
                <dd className="text-ink">{languageName}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">{t("cost")}</dt>
            <dd className="flex flex-col text-ink" data-testid="detail-cost">
              <span>{detail.costNote ?? t("costDefault", { group })}</span>
              {detail.ticketPolicy === "each_buys_own" ? <span>{t("ticketOwn")}</span> : null}
            </dd>
            <dt className="text-muted-foreground">{t("cancelPolicy")}</dt>
            <dd className="text-ink" data-testid="free-cancel">
              {cancelBy.getTime() > now.getTime() ? t("freeCancel", { when: cancelWhen }) : t("freeCancelEnded")}
            </dd>
          </dl>
        </section>

        <section aria-labelledby="people-title" className="flex flex-col gap-3 border-t border-border pt-4">
          <h2 id="people-title" className="text-title text-ink">
            {t("people", { group })}
          </h2>
          <MemberGroup title={t("host")} members={host ? [host] : []} empty={null} testId="host" {...memberProps} />
          <MemberGroup title={t("guests")} members={guests} empty={t("noGuests")} testId="guests" {...memberProps} />
        </section>

        <ShareToggle />
      </article>

      <div className="fixed inset-x-0 bottom-[calc(var(--jt-tabbar-height)+env(safe-area-inset-bottom))] z-20 mx-auto w-full max-w-md border-t border-border bg-surface px-4 py-3">
        <LiveAction />
      </div>
    </DetailLiveProvider>
  );
}

function MemberGroup({
  title,
  members,
  empty,
  testId,
  accounts,
  stores,
  group,
  someone,
  slotId,
  viewerId,
}: {
  title: string;
  members: DetailMember[];
  empty: string | null;
  testId: string;
  /** get_slot_social_links로 열람 가능한 계정(user_id별). 없으면 배지만 보인다 */
  accounts: SlotSocial["accounts"];
  /** get_slot_host_store로 열람 가능한 호스트 점포(JT-312) */
  stores?: SlotSocial["stores"];
  group: string;
  /** 이름이 없을 때 시트 제목에 쓰는 말 */
  someone: string;
  slotId: string;
  /** 로그인 사용자 ID(본인 행에는 신고 버튼이 없다). 비로그인이면 null */
  viewerId: string | null;
}) {
  if (!members.length && !empty) return null;
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <h3 className="text-label text-muted-foreground">{title}</h3>
      {members.length ? (
        <ul className="flex flex-col gap-1">
          {members.map((member) => (
            <li key={member.userId} className="flex flex-wrap items-center gap-x-2">
              <ProfileChip
                firstName={member.firstName}
                nationality={member.nationality}
                ageGroup={member.ageGroup}
                gender={member.gender}
                verifiedVisits={member.verifiedVisits}
              />
              {member.role === "host" ? (
                hostTrustKinds(member).map((kind) => <TrustBadge key={kind} kind={kind} />)
              ) : (
                <>
                  {member.snsVerified ? <TrustBadge kind="account" /> : null}
                  {member.idVerified ? <TrustBadge kind="id" /> : null}
                </>
              )}
              {accounts[member.userId]?.length || stores?.[member.userId] ? (
                <MemberAccounts
                  name={member.firstName?.trim() || someone}
                  group={group}
                  accounts={accounts[member.userId] ?? []}
                  store={stores?.[member.userId] ?? null}
                />
              ) : null}
              {viewerId && viewerId !== member.userId ? (
                <MemberReport slotId={slotId} userId={member.userId} name={member.firstName?.trim() || someone} group={group} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}
