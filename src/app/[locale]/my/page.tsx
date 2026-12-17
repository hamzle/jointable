import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/routing";

// 탭 자리만 잡아 둔 빈 화면. 내용과 로그인 확인은 해당 백로그 항목에서 만든다(JT-3xx 내 일정).
export default async function MyPage({ params }: PageProps<"/[locale]/my">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("tabs");

  return (
    <main className="px-4 py-6">
      <h1 className="text-title-lg">{t("my")}</h1>
    </main>
  );
}
