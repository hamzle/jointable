import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { HotelDetailView } from "@/components/admin/hotel-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { HotelLoadError, loadAdminHotel, lobbyQr } from "@/lib/admin/hotels";
import { loadAreas, VenueLoadError } from "@/lib/admin/venues";
import { loadWalkTimes, type WalkTimeRow } from "@/lib/admin/walk-times";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

type Props = PageProps<"/[locale]/admin/hotels/[id]">;

// 숙소 상세(JT-809): 정보 수정, 도보 시간(JT-808), 로비 QR. id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다
export default function AdminHotelPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <HotelFromParams params={params} />
    </Suspense>
  );
}

async function HotelFromParams({ params }: Pick<Props, "params">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.hotels");
  return (
    <>
      <Link href="/admin/hotels" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <HotelContent locale={locale as Locale} id={id} />
    </>
  );
}

async function HotelContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.hotels");

  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(id);
  } catch (error) {
    log.error("admin", "hotel load failed", {
      step: error instanceof HotelLoadError || error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof HotelLoadError || error instanceof VenueLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!loaded) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <HotelDetailView hotel={loaded.hotel} areas={loaded.areas} qr={lobbyQr(loaded.hotel.qrCode)} walkTimes={loaded.walkTimes} />;
}

async function load(id: string) {
  const hotel = await loadAdminHotel(id);
  if (!hotel) return null;
  const [areas, walkTimes] = await Promise.all([loadAreas(), loadWalkTimesSafe(id)]);
  return { hotel, areas, walkTimes };
}

/** 도보 시간을 읽지 못해도 숙소 화면(정보 수정, 로비 QR)은 연다 */
async function loadWalkTimesSafe(id: string): Promise<WalkTimeRow[] | null> {
  try {
    return await loadWalkTimes(id);
  } catch (error) {
    log.error("admin", "walk time load failed", { name: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}
