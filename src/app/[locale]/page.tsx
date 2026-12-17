import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { FeedContextHeader } from "@/components/feed/feed-context-header";
import { IntroSheet } from "@/components/feed/intro-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 피드 목록은 JT-204에서 만든다. 머리글과 탭바는 앱 셸(layout)에 있다.
export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  // 유효성 검사는 layout이 한다(없는 로케일이면 notFound).
  setRequestLocale(locale as Locale);

  return (
    <main className="flex flex-col gap-4 px-4 py-4">
      <Suspense fallback={<Skeleton className="h-11 w-3/4" />}>
        <FeedContextHeader locale={locale as Locale} />
      </Suspense>
      <IntroSheet />
    </main>
  );
}
