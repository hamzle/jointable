"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { useRouter } from "@/lib/i18n/navigation";
import { routing, type Locale } from "@/lib/i18n/routing";

/** 화면 우측 상단 언어 선택(04 S2 "[EN ▾]"). 선택은 NEXT_LOCALE 쿠키로 저장된다. */
export function LocaleSwitcher() {
  const t = useTranslations("localeSwitcher");
  const locale = useLocale();
  const router = useRouter();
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
          // 주소는 바꿀 때 읽는다. 렌더 중 usePathname()은 동적 경로의 정적 셸 생성을 막는다
          // (localePrefix "never"라 브라우저 주소가 곧 앱 경로다)
          const pathname = window.location.pathname;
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
