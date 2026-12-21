import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { ReportQueueView } from "@/components/admin/report-queue";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadReportQueue, ReportLoadError, reportQueueFilter, type ReportQueue } from "@/lib/admin/reports";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 신고 큐(JT-802, 04 S9). ?status=open|new|reviewing|resolved|dismissed|all&user=<uuid>
export default async function AdminReportsPage({ params, searchParams }: PageProps<"/[locale]/admin/reports">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.reports");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<QueueSkeleton />}>
        <ReportsContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function ReportsContent({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/reports">["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const raw = await searchParams;
  const filter = reportQueueFilter.parse({
    status: typeof raw.status === "string" ? raw.status : undefined,
    user: typeof raw.user === "string" ? raw.user : undefined,
  });
  let queue: ReportQueue | null;
  try {
    queue = await loadReportQueue(filter);
  } catch (error) {
    log.error("admin", "report queue load failed", {
      step: error instanceof ReportLoadError ? error.step : "thrown",
      code: error instanceof ReportLoadError ? error.code : undefined,
    });
    queue = null;
  }
  return <ReportQueueView queue={queue} filter={filter} locale={locale} />;
}

function QueueSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      <div className="flex gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-11 w-24 rounded-chip bg-surface-sunken" />
        ))}
      </div>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-11 w-full rounded-input bg-surface-sunken" />
      ))}
    </div>
  );
}
