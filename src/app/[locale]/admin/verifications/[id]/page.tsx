import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { VerificationDetailView } from "@/components/admin/verification-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadVerification, VerificationLoadError, type VerificationDetail } from "@/lib/admin/social-verifications";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// SNS 인증 요청 한 건과 처리(JT-806). id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
export default function AdminVerificationPage({ params }: PageProps<"/[locale]/admin/verifications/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <VerificationFromParams params={params} />
    </Suspense>
  );
}

async function VerificationFromParams({ params }: { params: PageProps<"/[locale]/admin/verifications/[id]">["params"] }) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.verifications");
  return (
    <>
      <Link href="/admin/verifications" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <VerificationContent locale={locale as Locale} id={id} />
    </>
  );
}

async function VerificationContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.verifications");

  let request: VerificationDetail | null;
  try {
    request = await loadVerification(id);
  } catch (error) {
    log.error("admin", "verification load failed", {
      step: error instanceof VerificationLoadError ? error.step : "thrown",
      code: error instanceof VerificationLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!request) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <VerificationDetailView request={request} locale={locale} />;
}
