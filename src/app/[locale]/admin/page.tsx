import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { AuditTable } from "@/components/admin/audit-table";
import { ForbiddenState } from "@/components/admin/forbidden-state";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { AuditLoadError, loadRecentAudit, type AuditRow } from "@/lib/admin/audit";
import { operatorSession } from "@/lib/admin/guard";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 운영자 화면 첫 페이지(JT-801): 최근 운영 기록(감사 로그). 신고 큐 등은 JT-802~808에서 더한다.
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

  let rows: AuditRow[] | null;
  try {
    rows = await loadRecentAudit();
  } catch (error) {
    log.error("admin", "audit load failed", {
      step: error instanceof AuditLoadError ? error.step : "thrown",
      code: error instanceof AuditLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return <AuditTable rows={rows} locale={locale} />;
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
