import { getTranslations, setRequestLocale } from "next-intl/server";

import { LegalDocument } from "@/components/legal/legal-document";
import type { Locale } from "@/lib/i18n/routing";

// 개인정보 처리방침(10 3번). 로그인 없이 읽는다. 본문은 법무 검토 전 초안(messages legal.privacy)
export default async function PrivacyPage({ params }: PageProps<"/[locale]/privacy">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("legal.privacy");
  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <LegalDocument doc="privacy" />
    </main>
  );
}
