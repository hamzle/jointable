import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { INTENT_COOKIE, parseIntent } from "@/lib/intent";

// 신뢰 인증(04 S6) 임시 화면. 계정 목록·추가·인증과 본인 인증은 JT-501에서 만든다.
// 호스트 인증 게이트에서 왔으면(개설 의도 보존) "Back to hosting"으로 /slots/new에 돌아간다(JT-301).
export default async function TrustPage({ params }: PageProps<"/[locale]/me/trust">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("trust");

  return (
    <main className="flex flex-col gap-3 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <p className="text-body text-ink">{t("intro")}</p>
      <p className="text-body-sm text-muted-foreground">{t("soon")}</p>
      <Suspense fallback={null}>
        <BackToHosting label={t("backToHosting")} />
      </Suspense>
    </main>
  );
}

async function BackToHosting({ label }: { label: string }) {
  const intent = parseIntent((await cookies()).get(INTENT_COOKIE)?.value);
  if (intent?.kind !== "create") return null;
  return (
    <Button asChild variant="secondary" className="mt-3 w-full">
      <Link href="/slots/new">{label}</Link>
    </Button>
  );
}
