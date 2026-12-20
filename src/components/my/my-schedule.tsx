import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { ReviewButton } from "@/components/review/review-button";
import type { ReviewTarget } from "@/components/review/review-sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { resolveFeedContext } from "@/lib/entry/resolve";
import { loadMySchedule, MyScheduleError, type MySchedule as Schedule } from "@/lib/my/schedule";
import { listMyReviewTargets } from "@/lib/rpc/user";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { createClient } from "@/lib/supabase/server";
import { loadMyRequests, MyRequestsError, type MyRequest } from "@/lib/venue-request/mine";
import { MyEmpty, MyError, MySignedOut } from "./my-states";
import { PlaceRequests } from "./place-requests";
import { UpcomingList } from "./upcoming-list";
import { log } from "@/lib/log";

/**
 * 내 일정(04 S5, JT-401). 요청 시점에 세션으로 읽는다(RLS). 상단에 "Place requests"(JT-702, 장소 요청 카드).
 * 요청 조회가 실패해도 일정은 보이고, 일정이 없어도 요청이 있으면 빈 화면 대신 요청과 "Upcoming"을 보인다.
 * 지난 모임에 아직 평가하지 않은 사람이 있으면 "Rate people"(JT-604, list_my_review_targets). 이 조회가 실패해도 일정은 보인다.
 */
export async function MySchedule({ locale }: { locale: Locale }) {
  await connection();
  const now = new Date();
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <MySignedOut />;

  let schedule: Schedule;
  const targetsPromise = listMyReviewTargets(db);
  const requestsPromise: Promise<MyRequest[] | null> = resolveFeedContext(db)
    .then((context) => loadMyRequests(db, { userId, locale, now, context }))
    .catch((error: unknown) => {
      if (error instanceof MyRequestsError) log.error("my", "requests failed", { step: error.step, code: error.code });
      else log.error("my", "requests failed");
      return null;
    });
  try {
    schedule = await loadMySchedule(db, { userId, locale, now });
  } catch (error) {
    if (error instanceof MyScheduleError) log.error("my", "schedule failed", { step: error.step, code: error.code });
    else log.error("my", "schedule failed");
    return <MyError />;
  }
  const requests = await requestsPromise;
  if (!schedule.upcoming.length && !schedule.past.length && requests?.length === 0) return <MyEmpty />;

  const t = await getTranslations("my");
  const tReview = await getTranslations("review");
  const targets = await targetsPromise;
  const reviewTargets = new Map<string, ReviewTarget[]>();
  if (targets.ok) {
    for (const row of targets.data) {
      const list = reviewTargets.get(row.out_slot_id) ?? [];
      list.push({ userId: row.out_user_id, name: row.out_first_name?.trim() || tReview("someone"), host: row.out_role === "host" });
      reviewTargets.set(row.out_slot_id, list);
    }
  }
  const tCard = await getTranslations("slotCard");
  const day = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return label.kind === "date" ? label.text : tCard(label.kind);
  };

  return (
    <div className="flex flex-col gap-6">
      <PlaceRequests requests={requests ?? []} failed={requests === null} now={now} locale={locale} />
      <section aria-labelledby="my-upcoming-title" className="flex flex-col gap-3">
        <h2 id="my-upcoming-title" className="text-title text-ink">
          {t("upcoming")}
        </h2>
        {schedule.upcoming.length ? (
          <UpcomingList items={schedule.upcoming} hasLink={schedule.hasLink} now={now.toISOString()} />
        ) : (
          <p className="text-body text-muted-foreground" data-testid="my-no-upcoming">
            {t("noUpcoming")}{" "}
            <Link href="/" className="text-label text-indigo-600 underline-offset-4 hover:underline">
              {t("findTable")}
            </Link>
          </p>
        )}
      </section>

      {schedule.past.length ? (
        <section aria-labelledby="my-past-title" className="flex flex-col gap-3">
          <h2 id="my-past-title" className="text-title text-ink">
            {t("past")}
          </h2>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface" data-testid="my-past">
            {schedule.past.map((item) => {
              const start = new Date(item.start);
              const toReview = reviewTargets.get(item.slotId);
              return (
                <li key={item.slotId} className="flex flex-col gap-3 p-4" data-testid="my-past-item">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <Link
                        href={`/slots/${item.slotId}`}
                        className="truncate text-body text-ink underline-offset-4 hover:underline"
                      >
                        {item.title}
                      </Link>
                      <span className="text-body-sm text-muted-foreground tabular-nums">
                        {`${day(start)} ${timeLabel(start, locale)}`}
                      </span>
                    </div>
                    {item.label === "cancelled" ? (
                      <StatusPill status="cancelled" />
                    ) : (
                      <span
                        className="shrink-0 rounded-chip bg-surface-sunken px-2.5 py-1 text-caption text-ink"
                        data-testid="my-past-label"
                      >
                        {t(`pastLabel.${item.label}`)}
                      </span>
                    )}
                  </div>
                  {toReview?.length ? (
                    <ReviewButton slotId={item.slotId} title={item.title} group={item.group} targets={toReview} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
