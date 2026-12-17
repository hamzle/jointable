import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/routing";

// 피드는 JT-204에서 만든다. 머리글과 탭바는 앱 셸(layout)에 있다.
export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  // 유효성 검사는 layout이 한다(없는 로케일이면 notFound).
  setRequestLocale(locale as Locale);

  return <main className="px-4 py-8" />;
}
