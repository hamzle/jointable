import { getTranslations } from "next-intl/server";

import type { PersonRef, ReportDetail } from "@/lib/admin/reports";
import { NEXT_STATUSES, NOTE_MAX } from "@/lib/admin/reports";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { reasonLabel } from "./report-queue";
import { ReportStatusForm } from "./report-status-form";
import { ReportStatusPill } from "./report-status-pill";
import { PersonName } from "./person-name";

/** 신고 상세(JT-802): 왼쪽 신고 내용, 오른쪽 상태 바꾸기(넓은 화면). 좁은 화면에서는 위아래 */
export async function ReportDetailView({ report, locale }: { report: ReportDetail; locale: Locale }) {
  const t = await getTranslations("admin.reports");
  const tReason = await getTranslations("report.reasons");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const received = time.format(new Date(report.createdAt));

  // 사람: 이름(누르면 관련 신고만) + 사용자 관리(JT-803). 신고 대상이면 이 신고를 정지 이력에 연결할 수 있게 넘긴다
  const person = (ref: PersonRef, linkReport: boolean) => {
    const name = ref.name ?? t("unknownPerson");
    return (
      <div className="flex flex-col items-start">
        <Link
          href={{ pathname: "/admin/reports", query: { status: "all", user: ref.id } }}
          className="inline-flex min-h-11 flex-col justify-center text-primary underline-offset-4 hover:underline"
        >
          <PersonName person={ref} fallback={t("unknownPerson")} />
          <span className="text-caption break-all text-muted-foreground tabular-nums">{ref.id}</span>
          <span className="sr-only">{t("personFilterHint")}</span>
        </Link>
        <Link
          href={linkReport ? { pathname: `/admin/users/${ref.id}`, query: { report: report.id } } : `/admin/users/${ref.id}`}
          className="inline-flex min-h-11 items-center text-label text-primary underline-offset-4 hover:underline"
          data-testid="report-manage-user"
        >
          {t("viewUser")}
          <span className="sr-only"> {name}</span>
        </Link>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg text-ink">{t("detailTitle", { time: received })}</h1>
        <ReportStatusPill status={report.status} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <dt className="text-label text-muted-foreground">{t("fields.reason")}</dt>
          <dd className="text-body text-ink">{reasonLabel(report.reason, tReason)}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.detail")}</dt>
          <dd className="text-body whitespace-pre-wrap break-words text-ink" data-testid="report-detail-text">
            {report.detail ?? <span className="text-muted-foreground">{t("fields.noDetail")}</span>}
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.target")}</dt>
          <dd>{report.target ? person(report.target, true) : <span className="text-body text-muted-foreground">{t("noTarget")}</span>}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.otherReports")}</dt>
          <dd className="text-body text-ink">{report.target ? t("otherReportsCount", { count: report.otherReportsAboutTarget }) : "-"}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.reporter")}</dt>
          <dd>{person(report.reporter, false)}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.table")}</dt>
          <dd>
            {report.slot ? (
              <Link
                href={{ pathname: `/admin/tables/${report.slot.id}`, query: { report: report.id } }}
                data-testid="report-table-link"
                className="inline-flex min-h-11 flex-col justify-center text-primary underline-offset-4 hover:underline"
              >
                <span>{report.slot.title}</span>
                <span className="text-caption text-muted-foreground">{time.format(new Date(report.slot.startTime))}</span>
              </Link>
            ) : (
              <span className="text-body text-muted-foreground">{t("noTable")}</span>
            )}
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.handled")}</dt>
          <dd className="text-body text-ink">
            {report.handledAt
              ? t("handledBy", { name: report.handledBy?.name ?? t("unknownPerson"), time: time.format(new Date(report.handledAt)) })
              : t("notHandled")}
          </dd>
        </dl>
        <ReportStatusForm
          key={`${report.status}:${report.handledAt ?? ""}`}
          reportId={report.id}
          current={report.status}
          options={[...NEXT_STATUSES[report.status]]}
          note={report.note ?? ""}
          noteMax={NOTE_MAX}
        />
      </div>
    </div>
  );
}
