import { Inbox } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import {
  VERIFICATION_QUEUE_LIMIT,
  VERIFICATION_TARGET_HOURS,
  VERIFICATION_VIEWS,
  type VerificationQueue,
  type VerificationQueueFilter,
  type VerificationView,
} from "@/lib/admin/social-verifications";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { RequestFlag } from "./admin-request-pill";
import { VerificationPill } from "./verification-pill";

function queueHref(view: VerificationView) {
  return view === "pending" ? "/admin/verifications" : { pathname: "/admin/verifications", query: { status: view } };
}

/** SNS 인증 요청 대기열(JT-806): 상태 보기 탭, 데스크톱 우선 표(좁은 화면에서는 표만 가로 스크롤) */
export async function VerificationQueueView({
  queue,
  filter,
  locale,
}: {
  queue: VerificationQueue | null;
  filter: VerificationQueueFilter;
  locale: Locale;
}) {
  const t = await getTranslations("admin.verifications");
  const tPlatforms = await getTranslations("social.platforms");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("views.label")}>
        <ul className="flex flex-wrap gap-2">
          {VERIFICATION_VIEWS.map((view) => {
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
                  data-testid={`verification-view-${view}`}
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
        <div
          className="relative overflow-x-auto rounded-card border border-border bg-surface"
          tabIndex={0}
          role="region"
          aria-labelledby="verification-queue-caption"
        >
          <table className="w-full min-w-3xl border-collapse text-left text-body-sm text-ink">
            <caption id="verification-queue-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {queue.rows.length >= VERIFICATION_QUEUE_LIMIT
                ? t("captionLimited", { count: VERIFICATION_QUEUE_LIMIT })
                : t("caption", { count: queue.rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.submitted")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.account")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.code")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.requester")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.handledBy")}</th>
              </tr>
            </thead>
            <tbody>
              {queue.rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top" data-testid="verification-row" data-request-id={row.id}>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    <Link
                      href={`/admin/verifications/${row.id}`}
                      className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
                    >
                      {row.submittedAt ? <time dateTime={row.submittedAt}>{time.format(new Date(row.submittedAt))}</time> : "-"}
                      <span className="sr-only">{t("open")}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex min-h-11 flex-col justify-center">
                      <span className="break-all">@{row.handle}</span>
                      <span className="text-caption text-muted-foreground">{tPlatforms(row.platform)}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    <span className="inline-flex min-h-11 items-center" translate="no">
                      {row.code}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex min-h-11 items-center">{row.requester.name ?? t("unknownPerson")}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex min-h-11 flex-wrap items-center gap-1">
                      <VerificationPill status={row.status} />
                      {row.overdue ? (
                        <RequestFlag testId="verification-overdue">{t("overdue", { hours: VERIFICATION_TARGET_HOURS })}</RequestFlag>
                      ) : null}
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
