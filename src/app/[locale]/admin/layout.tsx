import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AdminNav } from "@/components/admin/admin-nav";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ToastProvider } from "@/components/ui/toast";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";

// 운영자 화면(JT-801): 데스크톱 우선 넓은 레이아웃, 탭바 없음. 접근은 proxy와 각 페이지가 막는다.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({ children, params }: LayoutProps<"/[locale]/admin">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin");

  return (
    <div data-slot="admin-shell" className="flex min-h-dvh flex-col bg-bg">
      <header className="border-b border-border bg-surface print:hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 md:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/admin" className="inline-flex min-h-11 items-center text-title-lg font-extrabold text-ink">
              JoinTable
            </Link>
            <span className="rounded-chip bg-surface-sunken px-2 py-1 text-label text-ink">{t("badge")}</span>
            <AdminNav />
          </div>
          <div className="flex items-center gap-3">
            <Link href="/" className="inline-flex min-h-11 items-center text-label text-primary underline-offset-4 hover:underline">
              {t("backToApp")}
            </Link>
            <LocaleSwitcher />
          </div>
        </div>
      </header>
      <ToastProvider>
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 md:px-6 print:p-0">{children}</main>
      </ToastProvider>
    </div>
  );
}
