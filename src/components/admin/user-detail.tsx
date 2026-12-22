import { CircleCheck, CircleSlash, UserX } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { SUSPENSION_NOTE_MAX, UPCOMING_LIMIT, type AdminUser } from "@/lib/admin/users";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { SuspensionForm } from "./suspension-form";

/** 상태 알약(정지, 탈퇴, 활동). 색만으로 구분하지 않도록 아이콘과 문구가 다르다. 탈퇴가 정지보다 앞선다 */
async function UserStatusPill({ suspended, deleted }: { suspended: boolean; deleted: boolean }) {
  const t = await getTranslations("admin.users.status");
  const state = deleted ? "deleted" : suspended ? "suspended" : "active";
  const Icon = { deleted: UserX, suspended: CircleSlash, active: CircleCheck }[state];
  return (
    <span
      data-testid="user-status"
      data-suspended={suspended}
      data-state={state}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap",
        { deleted: "bg-surface-sunken text-muted-foreground", suspended: "bg-ember-100 text-ember-text", active: "bg-soju-100 text-soju-700" }[state],
      )}
    >
      <Icon {...ICON_PROPS} className="size-4" />
      {t(state)}
    </span>
  );
}

/**
 * 사용자 상세(JT-803): 왼쪽 상태·신고 수·예정 모임·정지 이력, 오른쪽 정지·해제 폼(넓은 화면).
 * reportId는 신고 화면에서 넘어온 관련 신고(선택). 대상이 맞는지는 DB가 본다.
 */
export async function UserDetailView({
  user,
  locale,
  reportId,
  operatorId,
}: {
  user: AdminUser;
  locale: Locale;
  reportId: string | undefined;
  operatorId: string;
}) {
  const t = await getTranslations("admin.users");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: TIME_ZONE });
  const linkClass = "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg text-ink">{user.name}</h1>
        <UserStatusPill suspended={user.suspended} deleted={user.deletedAt !== null} />
      </div>
      <p className="-mt-4 text-caption break-all text-muted-foreground tabular-nums">{user.id}</p>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <dt className="text-label text-muted-foreground">{t("fields.joined")}</dt>
            <dd className="text-body text-ink">{date.format(new Date(user.createdAt))}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.profile")}</dt>
            <dd className="text-body text-ink" data-testid="user-profile-state">
              {user.deletedAt
                ? t("profile.deleted", { date: date.format(new Date(user.deletedAt)) })
                : user.onboarded
                  ? t("profile.complete")
                  : t("profile.incomplete")}
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.reportsAbout")}</dt>
            <dd className="text-body text-ink" data-testid="user-reports-about">
              {t("reportCount", { count: user.reportsAbout })}
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.reportsBy")}</dt>
            <dd className="text-body text-ink">{t("reportCount", { count: user.reportsBy })}</dd>
          </dl>
          <Link href={{ pathname: "/admin/reports", query: { status: "all", user: user.id } }} className={cn(linkClass, "self-start")}>
            {t("seeReports")}
          </Link>

          <section className="flex flex-col gap-2" aria-labelledby="user-upcoming-title">
            <h2 id="user-upcoming-title" className="text-title text-ink">
              {t("upcoming.title")}
            </h2>
            <p className="text-body-sm text-muted-foreground">{t("upcoming.hint")}</p>
            {user.upcoming.length === 0 ? (
              <p className="text-body text-muted-foreground">{t("upcoming.empty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface" data-testid="user-upcoming">
                {user.upcoming.map((table) => (
                  <li key={table.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
                    <Link href={`/admin/tables/${table.id}`} className={cn(linkClass, "flex-col items-start justify-center")}>
                      <span>{table.title}</span>
                      <span className="text-caption text-muted-foreground tabular-nums">{time.format(new Date(table.startTime))}</span>
                    </Link>
                    <span className="text-label text-ink">{table.role === "host" ? t("upcoming.host") : t("upcoming.guest")}</span>
                  </li>
                ))}
              </ul>
            )}
            {user.upcoming.length >= UPCOMING_LIMIT ? (
              <p className="text-caption text-muted-foreground">{t("upcoming.limited", { count: UPCOMING_LIMIT })}</p>
            ) : null}
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="user-history-title">
            <h2 id="user-history-title" className="text-title text-ink">
              {t("history.title")}
            </h2>
            {user.history.length === 0 ? (
              <p className="text-body text-muted-foreground">{t("history.empty")}</p>
            ) : (
              <ol className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface" data-testid="user-history">
                {user.history.map((record) => (
                  <li key={record.id} className="flex flex-col gap-1 px-4 py-3" data-action={record.action}>
                    <p className="text-label text-ink">
                      {record.action === "suspend" ? t("history.suspend") : t("history.unsuspend")}
                    </p>
                    <p className="text-caption text-muted-foreground">
                      {t("history.by", {
                        name: record.operator.name ?? t("unknownPerson"),
                        time: time.format(new Date(record.createdAt)),
                      })}
                    </p>
                    <p className="text-body-sm whitespace-pre-wrap break-words text-ink">{record.note}</p>
                    {record.action === "suspend" ? (
                      <p className="text-caption text-muted-foreground">
                        {t("history.cleanup", { left: record.leftTables, cancelled: record.cancelledTables })}
                      </p>
                    ) : null}
                    {record.reportId ? (
                      <Link href={`/admin/reports/${record.reportId}`} className={cn(linkClass, "self-start text-body-sm")}>
                        {t("history.report")}
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {user.deletedAt && !user.suspended ? (
          <section className="flex flex-col gap-2 self-start rounded-card border border-border bg-surface p-4" data-testid="user-deleted-note">
            <h2 className="text-title text-ink">{t("deleted.title")}</h2>
            <p className="text-body text-muted-foreground">{t("deleted.body")}</p>
          </section>
        ) : (
        <SuspensionForm
          key={`${user.suspended}:${user.history[0]?.id ?? 0}`}
          userId={user.id}
          suspended={user.suspended}
          upcomingCount={user.upcoming.length}
          reportId={reportId}
          isSelf={user.id === operatorId}
          noteMax={SUSPENSION_NOTE_MAX}
        />
        )}
      </div>
    </div>
  );
}
