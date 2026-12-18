import { getTranslations, setRequestLocale } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";

// 비제휴 장소 요청(04 S4b) 임시 화면. 요청 폼과 request_venue_slot 호출은 JT-701에서 만든다.
export default async function RequestPlacePage({ params }: PageProps<"/[locale]/slots/request">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("requestPlace");

  return (
    <main className="flex flex-col gap-3 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <p className="text-body text-ink">{t("intro")}</p>
      <p className="text-body-sm text-muted-foreground">{t("soon")}</p>
      <Button asChild variant="secondary" className="mt-3 w-full">
        <Link href="/slots/new">{t("back")}</Link>
      </Button>
    </main>
  );
}
