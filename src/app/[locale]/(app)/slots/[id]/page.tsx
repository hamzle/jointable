import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { SlotDetail } from "@/components/slot-detail/slot-detail";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/routing";

// 모임 상세(04 S3). 조회는 요청 시점에 한다(세션·RLS). 머리글과 탭바는 앱 셸에 있다.
// id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다(바깥은 정적 셸: 로딩 스켈레톤).
export default function SlotPage({ params }: PageProps<"/[locale]/slots/[id]">) {
  return (
    <main className="flex flex-col gap-4 px-4 py-2">
      <Suspense fallback={<DetailLoading />}>
        <SlotDetailFromParams params={params} />
      </Suspense>
    </main>
  );
}

async function SlotDetailFromParams({ params }: { params: PageProps<"/[locale]/slots/[id]">["params"] }) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  return <SlotDetail locale={locale as Locale} id={id} />;
}

function DetailLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4" data-testid="detail-loading">
      <Skeleton className="h-11 w-24" />
      <Skeleton className="h-10 w-1/2" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-40 w-full rounded-card" />
    </div>
  );
}
