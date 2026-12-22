import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { VerificationQueueView } from "@/components/admin/verification-queue";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import {
  loadVerificationQueue,
  VERIFICATION_TARGET_HOURS,
  VerificationLoadError,
  verificationQueueFilter,
  type VerificationQueue,
} from "@/lib/admin/social-verifications";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 장소 요청 대기열(JT-805, D-13). ?status=open|approved|notify|rejected|expired|cancelled|all
export default async function AdminVerificationsPage({ params, searchParams }: PageProps<"/[locale]/admin/verifications">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.verifications");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description", { hours: VERIFICATION_TARGET_HOURS })}</p>
      </div>
      <Suspense fallback={<QueueSkeleton />}>
        <VerificationsContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function VerificationsContent({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/verifications">["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const raw = await searchParams;
  const filter = verificationQueueFilter.parse({ status: typeof raw.status === "string" ? raw.status : undefined });
  let queue: VerificationQueue | null;
  try {
    queue = await loadVerificationQueue(filter);
  } catch (error) {
    log.error("admin", "verification queue load failed", {
      step: error instanceof VerificationLoadError ? error.step : "thrown",
      code: error instanceof VerificationLoadError ? error.code : undefined,
    });
    queue = null;
  }
  return <VerificationQueueView queue={queue} filter={filter} locale={locale} />;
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
