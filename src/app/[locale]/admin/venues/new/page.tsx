import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { VenueForm } from "@/components/admin/venue-form";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { MAX_CONCURRENT_MIN } from "@/lib/admin/venue-fields";
import { loadAreas, VenueLoadError, type AreaOption } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 제휴 장소 추가(JT-807). 저장하면 상세 화면으로 가서 혜택·PIN·QR을 이어서 설정한다
export default async function AdminNewVenuePage({ params }: PageProps<"/[locale]/admin/venues/new">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.venues");

  return (
    <>
      <Link href="/admin/venues" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <h1 className="text-title-lg text-ink">{t("newTitle")}</h1>
      <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <NewVenueContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function NewVenueContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.venues");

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
      <VenueForm
        areas={areas}
        initial={{
          nameKo: "",
          nameEn: "",
          venueType: "restaurant",
          areaCode: areas[0]?.code ?? "",
          address: "",
          latitude: "",
          longitude: "",
          officialUrl: "",
          maxConcurrentSlots: String(Math.max(MAX_CONCURRENT_MIN, 2)),
          active: true,
        }}
      />
    </div>
  );
}
