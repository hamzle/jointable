import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import type { Locale } from "@/lib/i18n/routing";

// 403 화면(JT-801). 정적 페이지다. proxy가 운영자가 아닌 사용자의 /admin 요청에 이 HTML을 상태 403으로 돌려준다
// (rewrite하면 정적 셸의 200이 나가므로 proxy가 본문을 받아 직접 응답한다. src/proxy.ts)
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ForbiddenPage({ params }: PageProps<"/[locale]/forbidden">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("forbidden");
  return (
    <main className="flex flex-col px-4 py-6">
      <h1 className="sr-only">{t("title")}</h1>
      <ForbiddenState />
    </main>
  );
}
