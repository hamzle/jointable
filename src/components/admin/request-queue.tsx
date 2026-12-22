import { Inbox } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import {
  REQUEST_QUEUE_LIMIT,
  REQUEST_TARGET_HOURS,
  REQUEST_VIEWS,
  type RequestQueue,
  type RequestQueueFilter,
  type RequestRow,
  type RequestView,
} from "@/lib/admin/venue-requests";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { RequestFlag, AdminRequestPill } from "./admin-request-pill";

function queueHref(view: RequestView) {
  return view === "open" ? "/admin/requests" : { pathname: "/admin/requests", query: { status: view } };
}

export function categoryName(row: Pick<RequestRow, "categoryCode" | "categoryLabel">, locale: Locale): string {
  if (!row.categoryLabel) return row.categoryCode;
  return locale === "ko" ? row.categoryLabel.ko : row.categoryLabel.en;
}

/** 장소 요청 대기열(JT-805): 상태 보기 탭, 데스크톱 우선 표(좁은 화면에서는 표만 가로 스크롤) */
export async function RequestQueueView({ queue, filter, locale }: { queue: RequestQueue | null; filter: RequestQueueFilter; locale: Locale }) {
  const t = await getTranslations("admin.requests");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("views.label")}>
        <ul className="flex flex-wrap gap-2">
          {REQUEST_VIEWS.map((view) => {
            const current = view === filter.status;
            const label = t(`views.${view}`);
            const count = queue?.counts[view];
            return (
              <li key={view}>
                <Link
                  href={queueHref(view)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-chip border px-3 text-label",
                    current ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface text-ink",
                  )}
                  data-testid={`request-view-${view}`}
                >
                  {count === undefined ? label : t("viewCount", { label, count })}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {queue === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      ) : queue.rows.length === 0 ? (
        <EmptyState icon={Inbox} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="request-queue-caption">
          <table className="w-full min-w-4xl border-collapse text-left text-body-sm text-ink">
            <caption id="request-queue-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {queue.rows.length >= REQUEST_QUEUE_LIMIT ? t("captionLimited", { count: REQUEST_QUEUE_LIMIT }) : t("caption", { count: queue.rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.received")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.place")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.when")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.party")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.requester")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.handledBy")}</th>
              </tr>
            </thead>
            <tbody>
              {queue.rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top" data-testid="request-row" data-request-id={row.id}>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    <Link href={`/admin/requests/${row.id}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                      <time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time>
                      <span className="sr-only">{t("open")}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex min-h-11 flex-col justify-center">
                      <span className="break-words">{row.placeName}</span>
                      <span className="text-caption text-muted-foreground">{categoryName(row, locale)}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    <span className="inline-flex min-h-11 items-center">
                      <time dateTime={row.desiredStart}>{time.format(new Date(row.desiredStart))}</time>
                    </span>
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    <span className="inline-flex min-h-11 items-center">{row.partySize}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex min-h-11 items-center">{row.requester.name ?? t("unknownPerson")}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex min-h-11 flex-wrap items-center gap-1">
                      <AdminRequestPill status={row.status} />
                      {row.overdue ? <RequestFlag testId="request-overdue">{t("overdue", { hours: REQUEST_TARGET_HOURS })}</RequestFlag> : null}
                      {row.cancelledAfterApproval ? <RequestFlag testId="request-notify">{t("notifyBadge")}</RequestFlag> : null}
                      {row.usedSlotId ? <span className="text-caption text-muted-foreground">{t("used")}</span> : null}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex min-h-11 items-center">
                      {row.handledBy ? (row.handledBy.name ?? t("unknownPerson")) : <span className="text-muted-foreground">{t("nobody")}</span>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
