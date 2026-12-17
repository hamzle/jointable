import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/routing";
import { LocaleSwitcher } from "@/components/locale-switcher";

// 빈 셸. 피드는 JT-204에서 만든다.
export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  // 유효성 검사는 layout이 한다(없는 로케일이면 notFound).
  setRequestLocale(locale as Locale);

  return (
    <>
      <header className="flex items-center justify-between px-4 py-2">
        {/* 워드마크(05 7절): 브랜드 이름이라 번역하지 않는다 */}
        <span className="text-title-lg font-extrabold">JoinTable</span>
        <LocaleSwitcher />
      </header>
      <main className="px-4 py-8" />
    </>
  );
}
