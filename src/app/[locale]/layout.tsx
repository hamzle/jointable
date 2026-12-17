import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { AppHeader } from "@/components/shell/app-header";
import { AppShell } from "@/components/shell/app-shell";
import { routing } from "@/lib/i18n/routing";
import "../globals.css";

export const metadata: Metadata = {
  title: "JoinTable",
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <html lang={locale} className="h-full antialiased">
      <body className="min-h-dvh bg-background font-sans text-body text-foreground">
        <NextIntlClientProvider>
          <AppShell header={<AppHeader />}>{children}</AppShell>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
