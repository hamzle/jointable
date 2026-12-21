import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { ReportDetailView } from "@/components/admin/report-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadReport, ReportLoadError, type ReportDetail } from "@/lib/admin/reports";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 신고 한 건과 상태 변경(JT-802). id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다(slots/[id]와 같은 방식).
export default function AdminReportPage({ params }: PageProps<"/[locale]/admin/reports/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <ReportFromParams params={params} />
    </Suspense>
  );
}

async function ReportFromParams({ params }: { params: PageProps<"/[locale]/admin/reports/[id]">["params"] }) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.reports");
  return (
    <>
      <Link href="/admin/reports" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <ReportContent locale={locale as Locale} id={id} />
    </>
  );
}

async function ReportContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.reports");

  let report: ReportDetail | null;
  try {
    report = await loadReport(id);
  } catch (error) {
    log.error("admin", "report load failed", {
      step: error instanceof ReportLoadError ? error.step : "thrown",
      code: error instanceof ReportLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!report) {
    return (
      <>
        <h1 className="text-title-lg text-ink">{t("notFound")}</h1>
      </>
    );
  }
  return <ReportDetailView report={report} locale={locale} />;
}
