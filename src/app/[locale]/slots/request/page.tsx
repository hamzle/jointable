import { setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { RequestPlace } from "@/components/place-request/request-place";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 비제휴 장소 요청(04 S4b, JT-701). ?category=<code>로 카테고리를 받는다(개설 2단계의 "Request a place").
export default async function RequestPlacePage({ params, searchParams }: PageProps<"/[locale]/slots/request">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <main className="flex flex-col gap-4 px-4 py-2">
      <Suspense fallback={<RequestLoading />}>
        <RequestContent locale={locale} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function RequestContent({
  locale,
  searchParams,
}: {
  locale: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const raw = (await searchParams).category;
  return <RequestPlace locale={locale} categoryParam={typeof raw === "string" ? raw : null} />;
}

function RequestLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="request-loading">
      <Skeleton className="h-11 w-24" />
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}
