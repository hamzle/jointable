import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { PartnerVenues } from "@/components/admin/venues-index";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAreas, loadPartnerVenues, VenueLoadError, type AdminVenueRow, type AreaOption } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 제휴 장소 관리(JT-807): 장소 목록 + 추가
export default async function AdminVenuesPage({ params }: PageProps<"/[locale]/admin/venues">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.venues");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg text-ink">{t("title")}</h1>
          <p className="text-body-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Link
          href="/admin/venues/new"
          className="inline-flex h-12 items-center rounded-input bg-primary px-5 text-label text-primary-foreground hover:bg-soju-700"
        >
          {t("add")}
        </Link>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <VenuesContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function VenuesContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  let rows: AdminVenueRow[] | null;
  let areas: AreaOption[] = [];
  try {
    [rows, areas] = await Promise.all([loadPartnerVenues(), loadAreas()]);
  } catch (error) {
    log.error("admin", "venues load failed", {
      step: error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof VenueLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return <PartnerVenues rows={rows} areas={areas} locale={locale} />;
}
