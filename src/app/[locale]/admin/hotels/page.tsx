import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { HotelsTable } from "@/components/admin/hotels-index";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { HotelLoadError, loadHotels, type AdminHotelRow } from "@/lib/admin/hotels";
import { loadAreas, VenueLoadError, type AreaOption } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 숙소 관리(JT-809): 숙소 목록 + 추가
export default async function AdminHotelsPage({ params }: PageProps<"/[locale]/admin/hotels">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.hotels");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg text-ink">{t("title")}</h1>
          <p className="text-body-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Link
          href="/admin/hotels/new"
          className="inline-flex h-12 items-center rounded-input bg-primary px-5 text-label text-primary-foreground hover:bg-soju-700"
        >
          {t("add")}
        </Link>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <HotelsContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function HotelsContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  let rows: AdminHotelRow[] | null;
  let areas: AreaOption[] = [];
  try {
    [rows, areas] = await Promise.all([loadHotels(), loadAreas()]);
  } catch (error) {
    log.error("admin", "hotels load failed", {
      step: error instanceof HotelLoadError || error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof HotelLoadError || error instanceof VenueLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return <HotelsTable rows={rows} areas={areas} locale={locale} />;
}
