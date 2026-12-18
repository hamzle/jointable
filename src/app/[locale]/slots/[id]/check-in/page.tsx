import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { CheckInScreen } from "@/components/check-in/check-in-screen";
import type { Locale } from "@/lib/i18n/routing";

// 체크인(04 S5). venue_qr 모임은 QR 스캔(JT-403), host_code 모임의 코드 입력은 JT-405에서 만든다.
// id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
export default async function CheckInPage({ params }: PageProps<"/[locale]/slots/[id]/check-in">) {
  return (
    <main className="flex flex-col gap-3 px-4 py-6">
      <Suspense fallback={<CheckInSkeleton />}>
        <CheckInContent params={params} />
      </Suspense>
    </main>
  );
}

async function CheckInContent({ params }: { params: PageProps<"/[locale]/slots/[id]/check-in">["params"] }) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  return <CheckInScreen slotId={id} locale={locale as Locale} />;
}

/** 로딩: 제목 줄과 카메라 자리 (문구 없이: 로케일은 Suspense 안에서 정해진다) */
function CheckInSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="h-7 w-32 animate-pulse rounded-chip bg-surface-sunken" />
      <div className="aspect-square w-full animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
