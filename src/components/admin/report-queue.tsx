import { Inbox } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { QUEUE_LIMIT, REPORT_REASONS, REPORT_VIEWS, type ReportReason, type PersonRef, type ReportQueue, type ReportQueueFilter, type ReportView } from "@/lib/admin/reports";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { ReportStatusPill } from "./report-status-pill";
import { PersonName } from "./person-name";

const ID_PREFIX = 8;

function queueHref(view: ReportView, user: string | undefined) {
  const query: Record<string, string> = {};
  if (view !== "open") query.status = view;
  if (user) query.user = user;
  return { pathname: "/admin/reports", query };
}

/** 사람 칸: 표시 이름 + 짧은 id(누르면 그 사람이 관련된 신고만 거른다), 사용자 관리 링크(JT-803) */
async function PersonCell({ person, view }: { person: PersonRef; view: ReportView }) {
  const t = await getTranslations("admin.reports");
  const name = person.name ?? t("unknownPerson");
  return (
    <div className="flex flex-col items-start">
      <Link
        href={queueHref(view, person.id)}
        className="inline-flex min-h-11 flex-col justify-center text-primary underline-offset-4 hover:underline"
        data-testid="report-person"
      >
        <PersonName person={person} fallback={t("unknownPerson")} />
        <span className="text-caption text-muted-foreground tabular-nums">{person.id.slice(0, ID_PREFIX)}</span>
        <span className="sr-only">{t("personFilterHint")}</span>
      </Link>
      <Link
        href={`/admin/users/${person.id}`}
        className="inline-flex min-h-11 items-center text-caption text-primary underline-offset-4 hover:underline"
      >
        {t("viewUser")}
        <span className="sr-only"> {name}</span>
      </Link>
    </div>
  );
}

/** 신고 큐(JT-802): 상태 보기 탭, 사람 필터, 데스크톱 우선 표(좁은 화면에서는 표만 가로 스크롤) */
export async function ReportQueueView({ queue, filter, locale }: { queue: ReportQueue | null; filter: ReportQueueFilter; locale: Locale }) {
  const t = await getTranslations("admin.reports");
  const tReason = await getTranslations("report.reasons");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

  const counts = queue?.counts;
  const countFor = (view: ReportView): number | null => {
    if (!counts) return null;
    if (view === "open") return counts.new + counts.reviewing;
    if (view === "all") return counts.new + counts.reviewing + counts.resolved + counts.dismissed;
    return counts[view];
  };

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("views.label")}>
        <ul className="flex flex-wrap gap-2">
          {REPORT_VIEWS.map((view) => {
            const current = view === filter.status;
            const count = countFor(view);
            const label = t(`views.${view}`);
            return (
              <li key={view}>
                <Link
                  href={queueHref(view, filter.user)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-chip border px-3 text-label",
                    current ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface text-ink",
                  )}
                  data-testid={`report-view-${view}`}
                >
                  {count === null ? label : t("viewCount", { label, count })}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {filter.user ? (
        <div className="flex flex-wrap items-center gap-3 rounded-card bg-surface-sunken px-4 py-2" data-testid="report-user-filter">
          <p className="text-body-sm text-ink">{t("userFilter", { name: queue?.user?.name ?? t("unknownPerson") })}</p>
          <Link href={queueHref(filter.status, undefined)} className="inline-flex min-h-11 items-center text-label text-primary underline-offset-4 hover:underline">
            {t("clearUser")}
          </Link>
        </div>
      ) : null}

      {queue === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      ) : queue.rows.length === 0 ? (
        <EmptyState icon={Inbox} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="report-queue-caption">
          <table className="w-full min-w-4xl border-collapse text-left text-body-sm text-ink">
            <caption id="report-queue-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {queue.rows.length >= QUEUE_LIMIT ? t("captionLimited", { count: QUEUE_LIMIT }) : t("caption", { count: queue.rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.received")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.reason")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.target")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.reporter")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.table")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
              </tr>
            </thead>
            <tbody>
              {queue.rows.map((row) => {
                const received = time.format(new Date(row.createdAt));
                return (
                  <tr key={row.id} className="border-t border-border align-top" data-testid="report-row" data-report-id={row.id}>
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                      <Link
                        href={`/admin/reports/${row.id}`}
                        className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
                      >
                        <time dateTime={row.createdAt}>{received}</time>
                        <span className="sr-only">{t("open")}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <span className="inline-flex min-h-11 items-center">{reasonLabel(row.reason, tReason)}</span>
                    </td>
                    <td className="px-4 py-2">
                      {row.target ? <PersonCell person={row.target} view={filter.status} /> : <span className="text-muted-foreground">{t("noTarget")}</span>}
                    </td>
                    <td className="px-4 py-2">
                      <PersonCell person={row.reporter} view={filter.status} />
                    </td>
                    <td className="px-4 py-2">
                      {row.slot ? (
                        <Link href={`/admin/tables/${row.slot.id}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                          {row.slot.title}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{t("noTable")}</span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <ReportStatusPill status={row.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type ReasonTranslator = Awaited<ReturnType<typeof getTranslations<"report.reasons">>>;
const KNOWN_REASONS: ReadonlySet<string> = new Set(REPORT_REASONS);

/** 사유 문구. CHECK 제약 밖의 값은 없지만, 생기면 코드 그대로 보인다 */
export function reasonLabel(reason: string, t: ReasonTranslator): string {
  return KNOWN_REASONS.has(reason) ? t(reason as ReportReason) : reason;
}
