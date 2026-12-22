import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuditTable } from "@/components/admin/audit-table";
import { ForbiddenState } from "@/components/admin/forbidden-state";
import { RequestSummaryCard } from "@/components/admin/request-summary";
import { VerificationSummaryCard } from "@/components/admin/verification-summary";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { AuditLoadError, loadRecentAudit, type AuditRow } from "@/lib/admin/audit";
import { operatorSession } from "@/lib/admin/guard";
import { loadVerificationSummary, VerificationLoadError, type VerificationSummary } from "@/lib/admin/social-verifications";
import { loadRequestSummary, RequestLoadError, type RequestSummary } from "@/lib/admin/venue-requests";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 운영자 화면 첫 페이지(JT-801): 장소 요청(JT-805)·SNS 인증 요청(JT-806) 요약과 최근 운영 기록(감사 로그).
export default async function AdminHomePage({ params }: PageProps<"/[locale]/admin">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.home");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<AuditSkeleton />}>
        <AdminHomeContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function AdminHomeContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const [rows, summary, verifications] = await Promise.all([loadAudit(), loadSummary(), loadVerifications()]);
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        <RequestSummaryCard summary={summary} />
        <VerificationSummaryCard summary={verifications} />
      </div>
      <AuditTable rows={rows} locale={locale} />
    </>
  );
}

async function loadAudit(): Promise<AuditRow[] | null> {
  try {
    return await loadRecentAudit();
  } catch (error) {
    log.error("admin", "audit load failed", {
      step: error instanceof AuditLoadError ? error.step : "thrown",
      code: error instanceof AuditLoadError ? error.code : undefined,
    });
    return null;
  }
}

async function loadSummary(): Promise<RequestSummary | null> {
  try {
    return await loadRequestSummary();
  } catch (error) {
    log.error("admin", "request summary load failed", {
      step: error instanceof RequestLoadError ? error.step : "thrown",
      code: error instanceof RequestLoadError ? error.code : undefined,
    });
    return null;
  }
}

async function loadVerifications(): Promise<VerificationSummary | null> {
  try {
    return await loadVerificationSummary();
  } catch (error) {
    log.error("admin", "verification summary load failed", {
      step: error instanceof VerificationLoadError ? error.step : "thrown",
      code: error instanceof VerificationLoadError ? error.code : undefined,
    });
    return null;
  }
}

/** 로딩: 표 머리와 몇 줄 자리 */
function AuditSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      <div className="h-6 w-48 rounded-chip bg-surface-sunken" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-11 w-full rounded-input bg-surface-sunken" />
      ))}
    </div>
  );
}
