import { BadgeCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { VERIFICATION_TARGET_HOURS, type VerificationSummary } from "@/lib/admin/social-verifications";
import { Link } from "@/lib/i18n/navigation";
import { RequestFlag } from "./admin-request-pill";

/** 운영자 첫 화면의 SNS 인증 요청 요약(JT-806, D-12): 운영자 알림 없이 대기열에서 처리하므로 여기서 건수를 보여 준다 */
export async function VerificationSummaryCard({ summary }: { summary: VerificationSummary | null }) {
  const t = await getTranslations("admin.verifications.summary");
  return (
    <section
      className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4"
      aria-labelledby="verification-summary-title"
      data-testid="verification-summary"
    >
      <h2 id="verification-summary-title" className="flex items-center gap-2 text-title text-ink">
        <BadgeCheck {...ICON_PROPS} className="size-5" />
        {t("title")}
      </h2>
      {summary === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body text-ink" data-testid="verification-summary-open">
            {t("open", { count: summary.pending })}
          </span>
          {summary.overdue > 0 ? (
            <RequestFlag testId="verification-summary-overdue">{t("overdue", { count: summary.overdue, hours: VERIFICATION_TARGET_HOURS })}</RequestFlag>
          ) : null}
        </div>
      )}
      <Link href="/admin/verifications" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("link")}
      </Link>
    </section>
  );
}
