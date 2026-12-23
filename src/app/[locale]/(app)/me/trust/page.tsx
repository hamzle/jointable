import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { TrustScreen } from "@/components/trust/trust-screen";
import { Button } from "@/components/ui/button";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { INTENT_COOKIE, parseIntent } from "@/lib/intent";
import { parseOAuthResult } from "@/lib/social/oauth/platforms";

// 신뢰 인증(04 S6, JT-501): SNS 계정 목록·추가·수정·삭제, 본인 인증 상태, 공개 범위 설명.
// 인증 시작(Verify)은 JT-502~504. SNS OAuth(JT-503)는 ?oauth=<결과>로 돌아오고 결과 안내를 맨 위에 보인다.
// 본인 인증(JT-504)은 Veriff 화면에서 ?identity=submitted로 돌아온다(결과는 웹훅이 따로 기록). 호스트 인증 게이트에서 왔으면(개설 의도 보존) "Back to hosting"으로 /slots/new에 돌아간다(JT-301).
export default async function TrustPage({ params, searchParams }: PageProps<"/[locale]/me/trust">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("trust");

  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body text-muted-foreground">{t("intro")}</p>
      </header>
      <Suspense fallback={<TrustSkeleton />}>
        <TrustContent searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <BackToHosting label={t("backToHosting")} />
      </Suspense>
    </main>
  );
}

async function TrustContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { oauth, identity } = await searchParams;
  return <TrustScreen oauthResult={parseOAuthResult(oauth)} identitySubmitted={identity === "submitted"} />;
}

async function BackToHosting({ label }: { label: string }) {
  const intent = parseIntent((await cookies()).get(INTENT_COOKIE)?.value);
  if (intent?.kind !== "create") return null;
  return (
    <Button asChild variant="secondary" className="w-full">
      <Link href="/slots/new">{label}</Link>
    </Button>
  );
}

/** 로딩: 계정 카드와 본인 인증 카드 자리 */
function TrustSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div className="h-6 w-48 rounded-chip bg-surface-sunken" />
      <div className="h-40 w-full rounded-card bg-surface-sunken" />
      <div className="h-28 w-full rounded-card bg-surface-sunken" />
    </div>
  );
}
