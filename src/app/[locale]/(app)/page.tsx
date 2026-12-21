import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { Feed } from "@/components/feed/feed";
import { FeedContextHeader } from "@/components/feed/feed-context-header";
import { IntroSheet } from "@/components/feed/intro-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 머리글과 탭바는 앱 셸(layout)에 있다.
export default async function Home({ params, searchParams }: PageProps<"/[locale]">) {
  const { locale } = await params;
  // 유효성 검사는 layout이 한다(없는 로케일이면 notFound).
  setRequestLocale(locale as Locale);

  return (
    <main className="flex flex-col gap-4 px-4 py-4">
      <Suspense fallback={<Skeleton className="h-11 w-3/4" />}>
        <FeedContextHeader locale={locale as Locale} />
      </Suspense>
      <Suspense fallback={<FeedLoading />}>
        <Feed locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
      <IntroSheet />
    </main>
  );
}

function FeedLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3" data-testid="feed-loading">
      <Skeleton className="h-11 w-full rounded-chip" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-48 w-full rounded-card" />
      ))}
    </div>
  );
}
