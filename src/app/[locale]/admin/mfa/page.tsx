import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { MfaPanel } from "@/components/admin/mfa-panel";
import { ADMIN_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";

// 운영자 2단계 인증(JT-801, D-3). 운영자만 들어온다. 이미 aal2면 운영자 화면으로 보낸다.
export default async function AdminMfaPage({ params }: PageProps<"/[locale]/admin/mfa">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.mfa");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<div className="h-64 w-full max-w-sm rounded-card bg-surface-sunken" aria-hidden />}>
        <MfaContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function MfaContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "ok") redirect({ href: ADMIN_PATH, locale });
  if (session.access !== "mfa_required") return <ForbiddenState />;
  return <MfaPanel />;
}
