import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { MeScreen } from "@/components/me/me-screen";
import type { Locale } from "@/lib/i18n/routing";

// 내 프로필(04 1절, JT-505): 표시 이름·사용 언어 수정, 성별·국적·연령대 읽기 전용,
// 신뢰 인증·차단 목록 링크, 앱 언어, 이메일 알림(JT-605), 로그아웃.
export default async function MePage({ params }: PageProps<"/[locale]/me">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("tabs");

  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("me")}</h1>
      <Suspense fallback={<MeSkeleton />}>
        <MeContent />
      </Suspense>
    </main>
  );
}

async function MeContent() {
  await connection();
  return <MeScreen />;
}

/** 로딩: 카드 자리 */
function MeSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <div className="h-36 w-full rounded-card bg-surface-sunken" />
      <div className="h-32 w-full rounded-card bg-surface-sunken" />
      <div className="h-40 w-full rounded-card bg-surface-sunken" />
    </div>
  );
}
