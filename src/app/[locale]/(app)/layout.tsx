import { setRequestLocale } from "next-intl/server";

import { AppHeader } from "@/components/shell/app-header";
import { AppShell } from "@/components/shell/app-shell";
import type { Locale } from "@/lib/i18n/routing";

// 사용자 화면: 가운데 모바일 컬럼 + 하단 탭바(05 4절). 운영자 화면(/admin)은 admin/layout.tsx를 쓴다.
export default async function AppLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <AppShell header={<AppHeader />}>{children}</AppShell>;
}
