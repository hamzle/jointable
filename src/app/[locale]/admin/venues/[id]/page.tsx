import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { VenueDetailView } from "@/components/admin/venue-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminVenue, loadAreas, VenueLoadError } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";
import { venueQrMatrix } from "@/lib/qr/print";

type Props = PageProps<"/[locale]/admin/venues/[id]">;

// 제휴 장소 상세(JT-807): 정보 수정, 혜택, 직원 PIN, 테이블 QR. id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다
export default function AdminVenuePage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <VenueFromParams params={params} />
    </Suspense>
  );
}

async function VenueFromParams({ params }: Pick<Props, "params">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.venues");
  return (
    <>
      <Link href="/admin/venues" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <VenueContent locale={locale as Locale} id={id} />
    </>
  );
}

async function VenueContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.venues");

  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(id);
  } catch (error) {
    log.error("admin", "venue load failed", {
      step: error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof VenueLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!loaded) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <VenueDetailView venue={loaded.venue} areas={loaded.areas} qr={loaded.qr} />;
}

async function load(id: string) {
  const venue = await loadAdminVenue(id);
  if (!venue) return null;
  const [areas, qr] = await Promise.all([loadAreas(), venueQrMatrix(venue.id)]);
  return { venue, areas, qr };
}
