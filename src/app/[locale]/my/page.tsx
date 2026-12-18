import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { MySchedule } from "@/components/my/my-schedule";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 내 일정(04 S5). 목록은 요청 시점에 세션으로 읽는다.
export default async function MyPage({ params }: PageProps<"/[locale]/my">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("my");

  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <Suspense fallback={<MyLoading />}>
        <MySchedule locale={locale as Locale} />
      </Suspense>
    </main>
  );
}

function MyLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3" data-testid="my-loading">
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-48 w-full rounded-card" />
      <Skeleton className="h-48 w-full rounded-card" />
    </div>
  );
}
