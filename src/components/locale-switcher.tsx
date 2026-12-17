"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/lib/i18n/navigation";
import { routing, type Locale } from "@/lib/i18n/routing";

/** 화면 우측 상단 언어 선택(04 S2 "[EN ▾]"). 선택은 NEXT_LOCALE 쿠키로 저장된다. */
export function LocaleSwitcher() {
  const t = useTranslations("localeSwitcher");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">{t("label")}</span>
      <select
        className="h-11 rounded-input border border-border bg-surface px-3 text-label text-ink disabled:text-disabled"
        value={locale}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value as Locale;
          startTransition(() => router.replace(pathname, { locale: next }));
        }}
      >
        {routing.locales.map((value) => (
          <option key={value} value={value} lang={value}>
            {t(`names.${value}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
