import { useTranslations } from "next-intl";

import { LEGAL_VERSION } from "@/lib/legal/version";
import { LEGAL_SECTIONS, type LegalDoc } from "@/lib/legal/documents";
import { cn } from "@/lib/utils";

/**
 * 약관·처리방침 본문(초안 표시, 버전, 절). 페이지(/terms, /privacy)와 동의 화면의 펼쳐 보기가 함께 쓴다.
 * headingLevel: 페이지에서는 h2, 시트 안에서는 h3(시트 제목 아래)
 */
export function LegalDocument({
  doc,
  headingLevel = 2,
  className,
}: {
  doc: LegalDoc;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const t = useTranslations("legal");
  const Heading: HeadingTag = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className={cn("flex flex-col gap-4", className)} data-testid={`legal-${doc}`}>
      <p role="note" className="rounded-card border border-border bg-surface-sunken p-3 text-body-sm text-ink">
        {t("draft")}
      </p>
      <p className="text-caption text-muted-foreground">{t("version", { version: LEGAL_VERSION })}</p>
      {doc === "terms" ? <TermsSections Heading={Heading} /> : <PrivacySections Heading={Heading} />}
    </div>
  );
}

type HeadingTag = "h2" | "h3";

function TermsSections({ Heading }: { Heading: HeadingTag }) {
  const t = useTranslations("legal.terms.sections");
  return LEGAL_SECTIONS.terms.map((key) => (
    <Section key={key} Heading={Heading} title={t(`${key}.title`)} body={t(`${key}.body`)} />
  ));
}

function PrivacySections({ Heading }: { Heading: HeadingTag }) {
  const t = useTranslations("legal.privacy.sections");
  return LEGAL_SECTIONS.privacy.map((key) => (
    <Section key={key} Heading={Heading} title={t(`${key}.title`)} body={t(`${key}.body`)} />
  ));
}

function Section({ Heading, title, body }: { Heading: HeadingTag; title: string; body: string }) {
  return (
    <section className="flex flex-col gap-1">
      <Heading className="text-title text-ink">{title}</Heading>
      <p className="text-body text-ink">{body}</p>
    </section>
  );
}
