import { getTranslations, setRequestLocale } from "next-intl/server";

import { LegalDocument } from "@/components/legal/legal-document";
import type { Locale } from "@/lib/i18n/routing";

// 이용약관(10 3번). 로그인 없이 읽는다. 본문은 법무 검토 전 초안(messages legal.terms)
export default async function TermsPage({ params }: PageProps<"/[locale]/terms">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("legal.terms");
  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <LegalDocument doc="terms" />
    </main>
  );
}
