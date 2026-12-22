import { getTranslations } from "next-intl/server";

import type { ReportStatus } from "@/lib/admin/reports";
import { CANCEL_NOTE_MAX, CANCEL_REASONS, type AdminTable } from "@/lib/admin/tables";
import { REPORT_STATUSES } from "@/lib/rpc/schemas";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { CancelSlotForm } from "./cancel-slot-form";
import { reasonLabel } from "./report-queue";
import { ReportStatusPill } from "./report-status-pill";
import { TableStatusPill } from "./table-status-pill";
import { PersonName } from "./person-name";

const isReportStatus = (value: string): value is ReportStatus => (REPORT_STATUSES as readonly string[]).includes(value);

/**
 * 모임 상세(JT-804): 왼쪽 모임 정보·참가자·신고·취소 기록, 오른쪽 강제 취소 폼(넓은 화면).
 * reportId는 신고 화면에서 넘어온 관련 신고(선택). 그 모임의 신고인지는 DB가 본다.
 */
export async function TableDetailView({ table, locale, reportId }: { table: AdminTable; locale: Locale; reportId: string | undefined }) {
  const t = await getTranslations("admin.tables");
  const tReason = await getTranslations("report.reasons");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const range = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).formatRange(
    new Date(table.startTime),
    new Date(table.endTime),
  );
  const linkClass = "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline";
  const ko = locale === "ko";
  const active = table.roster.filter((row) => row.status === "joined" || row.status === "checked_in").length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg text-ink">{table.title}</h1>
        <TableStatusPill status={table.status} />
      </div>
      <p className="-mt-4 text-caption break-all text-muted-foreground tabular-nums">{table.id}</p>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <dt className="text-label text-muted-foreground">{t("fields.time")}</dt>
            <dd className="text-body text-ink tabular-nums">{range}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.category")}</dt>
            <dd className="text-body text-ink">{table.category ? (ko ? table.category.labelKo : table.category.labelEn) : t("noCategory")}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.venue")}</dt>
            <dd className="text-body text-ink">{table.venue ? (ko ? table.venue.nameKo : (table.venue.nameEn ?? table.venue.nameKo)) : t("noVenue")}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.host")}</dt>
            <dd>
              <Link href={`/admin/users/${table.host.id}`} className={linkClass}>
                <PersonName person={table.host} fallback={t("unknownPerson")} />
              </Link>
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.seats")}</dt>
            <dd className="text-body text-ink">{t("seats", { joined: table.joined, max: table.max, min: table.min })}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.checkedIn")}</dt>
            <dd className="text-body text-ink tabular-nums">{table.checkedIn}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.checkin")}</dt>
            <dd className="text-body text-ink">{table.checkinMethod === "host_code" ? t("checkin.host_code") : t("checkin.venue_qr")}</dd>

            <dt className="text-label text-muted-foreground">{t("fields.womenOnly")}</dt>
            <dd className="text-body text-ink">{table.womenOnly ? t("yes") : t("no")}</dd>
          </dl>
          <Link href={`/slots/${table.id}`} className={cn(linkClass, "self-start")}>
            {t("guestPage")}
          </Link>

          {table.cancellation ? (
            <section className="flex flex-col gap-1 rounded-card border border-border bg-surface-sunken p-4" aria-labelledby="table-cancellation-title" data-testid="table-cancellation">
              <h2 id="table-cancellation-title" className="text-title text-ink">
                {t("cancellation.title")}
              </h2>
              <p className="text-caption text-muted-foreground">
                {t("cancellation.by", {
                  name: table.cancellation.operator.name ?? t("unknownPerson"),
                  time: time.format(new Date(table.cancellation.createdAt)),
                })}
              </p>
              <p className="text-label text-ink">{t(`reasons.${table.cancellation.reason}`)}</p>
              <p className="text-body-sm whitespace-pre-wrap break-words text-ink">{table.cancellation.note}</p>
              <p className="text-caption text-muted-foreground">
                {t("cancellation.counts", { cancelled: table.cancellation.cancelledParticipants, kept: table.cancellation.checkedInKept })}
              </p>
              <p className="text-caption text-muted-foreground">
                {t("cancellation.previous", { status: t(`status.${table.cancellation.previousStatus}`) })}
              </p>
              {table.cancellation.reportId ? (
                <Link href={`/admin/reports/${table.cancellation.reportId}`} className={cn(linkClass, "self-start text-body-sm")}>
                  {t("cancellation.report")}
                </Link>
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-col gap-2" aria-labelledby="table-roster-title">
            <h2 id="table-roster-title" className="text-title text-ink">
              {t("roster.title")}
            </h2>
            {table.roster.length === 0 ? (
              <p className="text-body text-muted-foreground">{t("roster.empty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface" data-testid="table-roster">
                {table.roster.map((row) => (
                  <li key={row.user.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2" data-status={row.status}>
                    <Link href={`/admin/users/${row.user.id}`} className={linkClass}>
                      <PersonName person={row.user} fallback={t("unknownPerson")} />
                    </Link>
                    <span className="text-body-sm text-ink">
                      {row.role === "host" ? t("roster.host") : t("roster.guest")}, {t(`roster.status.${row.status}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2" aria-labelledby="table-reports-title">
            <h2 id="table-reports-title" className="text-title text-ink">
              {t("reports.title")}
            </h2>
            {table.reports.length === 0 ? (
              <p className="text-body text-muted-foreground">{t("reports.empty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface">
                {table.reports.map((report) => (
                  <li key={report.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
                    <Link href={`/admin/reports/${report.id}`} className={cn(linkClass, "flex-col items-start justify-center")}>
                      <span>{reasonLabel(report.reason, tReason)}</span>
                      <span className="text-caption text-muted-foreground tabular-nums">{time.format(new Date(report.createdAt))}</span>
                      <span className="sr-only">{t("reports.open")}</span>
                    </Link>
                    {isReportStatus(report.status) ? <ReportStatusPill status={report.status} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <CancelSlotForm
          key={table.status}
          slotId={table.id}
          cancellable={table.cancellable}
          activeCount={active}
          reportId={reportId}
          reasons={[...CANCEL_REASONS]}
          noteMax={CANCEL_NOTE_MAX}
        />
      </div>
    </div>
  );
}
