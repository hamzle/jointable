import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { BlockedScreen } from "@/components/blocks/blocked-screen";
import type { Locale } from "@/lib/i18n/routing";

// 차단 목록(04 S8, JT-603): 내가 차단한 사람과 해제. 차단은 신고 완료 후 확인 시트에서 한다.
export default async function BlockedPage({ params }: PageProps<"/[locale]/me/blocks">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("blocks");

  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body text-muted-foreground">{t("intro")}</p>
      </header>
      <Suspense fallback={<BlockedSkeleton />}>
        <BlockedContent />
      </Suspense>
    </main>
  );
}

async function BlockedContent() {
  await connection();
  return <BlockedScreen />;
}

/** 로딩: 목록 행 자리 */
function BlockedSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      <div className="h-16 w-full rounded-card bg-surface-sunken" />
      <div className="h-16 w-full rounded-card bg-surface-sunken" />
    </div>
  );
}
