import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";

// 체크인 임시 화면. QR 스캔(venue_qr, JT-403)과 코드 입력(host_code, JT-404)은 해당 항목에서 만든다.
// id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
export default function CheckInPage({ params }: PageProps<"/[locale]/slots/[id]/check-in">) {
  return (
    <main className="flex flex-col gap-3 px-4 py-6">
      <Suspense fallback={null}>
        <CheckInSoon params={params} />
      </Suspense>
    </main>
  );
}

async function CheckInSoon({ params }: { params: PageProps<"/[locale]/slots/[id]/check-in">["params"] }) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("checkIn");
  return (
    <>
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <p className="text-body-sm text-muted-foreground">{t("soon")}</p>
      <Button asChild variant="secondary" className="mt-3 w-full">
        <Link href="/my">{t("back")}</Link>
      </Button>
    </>
  );
}
