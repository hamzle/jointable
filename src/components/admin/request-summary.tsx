import { Inbox } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { REQUEST_TARGET_HOURS, type RequestSummary } from "@/lib/admin/venue-requests";
import { Link } from "@/lib/i18n/navigation";
import { RequestFlag } from "./admin-request-pill";

/** 운영자 첫 화면의 장소 요청 요약(JT-805, D-13): 운영자 알림 없이 대기열에서 처리하므로 여기서 건수를 보여 준다 */
export async function RequestSummaryCard({ summary }: { summary: RequestSummary | null }) {
  const t = await getTranslations("admin.requests.summary");
  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4" aria-labelledby="request-summary-title" data-testid="request-summary">
      <h2 id="request-summary-title" className="flex items-center gap-2 text-title text-ink">
        <Inbox {...ICON_PROPS} className="size-5" />
        {t("title")}
      </h2>
      {summary === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body text-ink" data-testid="request-summary-open">
            {t("open", { count: summary.open })}
          </span>
          {summary.overdue > 0 ? <RequestFlag testId="request-summary-overdue">{t("overdue", { count: summary.overdue, hours: REQUEST_TARGET_HOURS })}</RequestFlag> : null}
          {summary.notify > 0 ? <RequestFlag testId="request-summary-notify">{t("notify", { count: summary.notify })}</RequestFlag> : null}
        </div>
      )}
      <Link href="/admin/requests" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("link")}
      </Link>
    </section>
  );
}
