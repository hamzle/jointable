import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { StatusPill } from "@/components/ui/status-pill";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { loadMySchedule, MyScheduleError, type MySchedule as Schedule } from "@/lib/my/schedule";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { createClient } from "@/lib/supabase/server";
import { MyEmpty, MyError, MySignedOut } from "./my-states";
import { UpcomingList } from "./upcoming-list";

/**
 * 내 일정(04 S5, JT-401). 요청 시점에 세션으로 읽는다(RLS). 상단의 "Place requests" 영역은 JT-702에서 채운다.
 */
export async function MySchedule({ locale }: { locale: Locale }) {
  await connection();
  const now = new Date();
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <MySignedOut />;

  let schedule: Schedule;
  try {
    schedule = await loadMySchedule(db, { userId, locale, now });
  } catch (error) {
    if (error instanceof MyScheduleError) console.error("[my] schedule failed", error.step, error.code);
    else console.error("[my] schedule failed");
    return <MyError />;
  }
  if (!schedule.upcoming.length && !schedule.past.length) return <MyEmpty />;

  const t = await getTranslations("my");
  const tCard = await getTranslations("slotCard");
  const day = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return label.kind === "date" ? label.text : tCard(label.kind);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* JT-702: 장소 요청(Place requests) 영역이 여기 들어온다 */}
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
              return (
                <li key={item.slotId} className="flex items-center justify-between gap-3 p-4" data-testid="my-past-item">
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
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
