import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { RequestQueueView } from "@/components/admin/request-queue";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadRequestQueue, REQUEST_TARGET_HOURS, RequestLoadError, requestQueueFilter, type RequestQueue } from "@/lib/admin/venue-requests";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 장소 요청 대기열(JT-805, D-13). ?status=open|approved|notify|rejected|expired|cancelled|all
export default async function AdminRequestsPage({ params, searchParams }: PageProps<"/[locale]/admin/requests">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.requests");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description", { hours: REQUEST_TARGET_HOURS })}</p>
      </div>
      <Suspense fallback={<QueueSkeleton />}>
        <RequestsContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function RequestsContent({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/requests">["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const raw = await searchParams;
  const filter = requestQueueFilter.parse({ status: typeof raw.status === "string" ? raw.status : undefined });
  let queue: RequestQueue | null;
  try {
    queue = await loadRequestQueue(filter);
  } catch (error) {
    log.error("admin", "request queue load failed", {
      step: error instanceof RequestLoadError ? error.step : "thrown",
      code: error instanceof RequestLoadError ? error.code : undefined,
    });
    queue = null;
  }
  return <RequestQueueView queue={queue} filter={filter} locale={locale} />;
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
