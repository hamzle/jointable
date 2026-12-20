"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { useRouter } from "@/lib/i18n/navigation";
import { saveLocaleAction } from "@/lib/profile/actions";
import { routing, type Locale } from "@/lib/i18n/routing";

/**
 * 화면 우측 상단 언어 선택(04 S2 "[EN ▾]"). 선택은 NEXT_LOCALE 쿠키로 저장된다.
 * 로그인했으면 계정에도 저장한다(이메일 알림 언어, JT-605). 저장 실패는 화면 전환을 막지 않는다.
 * Me 화면(JT-505)에도 같은 선택을 "App language" 이름으로 둔다(label).
 */
export function LocaleSwitcher({ label }: { label?: string } = {}) {
  const t = useTranslations("localeSwitcher");
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">{label ?? t("label")}</span>
      <select
        className="h-11 rounded-input border border-border-strong bg-surface px-3 text-label text-ink disabled:text-disabled"
        value={locale}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value as Locale;
          // 주소는 바꿀 때 읽는다. 렌더 중 usePathname()은 동적 경로의 정적 셸 생성을 막는다
          // (localePrefix "never"라 브라우저 주소가 곧 앱 경로다)
          const pathname = window.location.pathname;
          startTransition(async () => {
            await saveLocaleAction(next).catch(() => null);
            router.replace(pathname, { locale: next });
          });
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
