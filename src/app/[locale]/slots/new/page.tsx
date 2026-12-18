import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { NewSlot } from "@/components/slot-new/new-slot";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 모임 개설(04 S4). 진입 판단(로그인·온보딩·호스트 인증)은 요청 시점에 한다(세션·RLS).
export default async function NewSlotPage({ params }: PageProps<"/[locale]/slots/new">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <main className="flex flex-col gap-4 px-4 py-2">
      <Suspense fallback={<NewSlotLoading />}>
        <NewSlot locale={locale as Locale} />
      </Suspense>
    </main>
  );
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
