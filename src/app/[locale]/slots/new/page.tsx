import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { z } from "zod";

import { NewSlot } from "@/components/slot-new/new-slot";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 모임 개설(04 S4). 진입 판단(로그인·온보딩·호스트 인증)은 요청 시점에 한다(세션·RLS).
// ?request=<승인 요청 id>(JT-703)면 그 장소를 고른 채 2단계에서 시작한다. 형식이 틀리면 무시하지 않고 "쓸 수 없는 요청" 안내
export default async function NewSlotPage({ params, searchParams }: PageProps<"/[locale]/slots/new">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <main className="flex flex-col gap-4 px-4 py-2">
      <Suspense fallback={<NewSlotLoading />}>
        <NewSlotContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const requestIdSchema = z.guid();

async function NewSlotContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).request;
  // 형식이 틀린 값은 id로 쓰지 않되, 쓸 수 없는 요청이라는 안내는 보인다("invalid"는 어떤 승인 id와도 맞지 않는다)
  const requestId = typeof raw === "string" ? (requestIdSchema.safeParse(raw).success ? raw : "invalid") : null;
  return <NewSlot locale={locale} requestId={requestId} />;
}

function NewSlotLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="new-slot-loading">
      <Skeleton className="h-11 w-24" />
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-10 w-3/4" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}
