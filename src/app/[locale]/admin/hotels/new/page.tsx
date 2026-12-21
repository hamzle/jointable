import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { HotelForm } from "@/components/admin/hotel-form";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAreas, VenueLoadError, type AreaOption } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 숙소 추가(JT-809). 저장하면 상세 화면으로 가서 로비 QR을 인쇄한다
export default async function AdminNewHotelPage({ params }: PageProps<"/[locale]/admin/hotels/new">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.hotels");

  return (
    <>
      <Link href="/admin/hotels" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <h1 className="text-title-lg text-ink">{t("newTitle")}</h1>
      <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <NewHotelContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function NewHotelContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.hotels");

  let areas: AreaOption[];
  try {
    areas = await loadAreas();
  } catch (error) {
    log.error("admin", "areas load failed", { code: error instanceof VenueLoadError ? error.code : undefined });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  return (
    <div className="max-w-3xl">
      <HotelForm
        areas={areas}
        initial={{ name: "", areaCode: areas[0]?.code ?? "", address: "", latitude: "", longitude: "", active: true }}
      />
    </div>
  );
}
