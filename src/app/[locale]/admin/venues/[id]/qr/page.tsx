import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { PrintButton } from "@/components/admin/print-button";
import { VenueQr } from "@/components/admin/venue-qr";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminVenue, VenueLoadError } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";
import { venueQrMatrix } from "@/lib/qr/print";

type Props = PageProps<"/[locale]/admin/venues/[id]/qr">;

// 테이블 QR 인쇄 화면(JT-807). PDF는 브라우저 인쇄 창의 'PDF로 저장'으로 만든다(라이브러리 없음).
// 인쇄물 문구는 외국인 참가자와 직원을 위해 운영자 화면 언어와 상관없이 영어와 한국어를 함께 싣는다.
export default function AdminVenueQrPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <QrFromParams params={params} />
    </Suspense>
  );
}

async function QrFromParams({ params }: Pick<Props, "params">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.venues.print");
  return (
    <>
      <div className="flex flex-col gap-3 print:hidden">
        <Link href={`/admin/venues/${id}`} className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
          {t("back")}
        </Link>
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <QrContent locale={locale as Locale} id={id} />
    </>
  );
}

async function QrContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const tVenues = await getTranslations("admin.venues");
  const tCommon = await getTranslations("common");

  let venue: Awaited<ReturnType<typeof loadAdminVenue>>;
  let qr: Awaited<ReturnType<typeof venueQrMatrix>> = null;
  try {
    venue = await loadAdminVenue(id);
    if (venue) qr = await venueQrMatrix(venue.id);
  } catch (error) {
    log.error("admin", "venue qr load failed", {
      step: error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof VenueLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {tVenues("error")}
      </p>
    );
  }
  if (!venue) return <p className="text-body text-ink">{tVenues("notFound")}</p>;
  if (!qr) return <p className="text-body text-ink">{tVenues("qr.missing")}</p>;
  const [en, ko] = await Promise.all([
    getTranslations({ locale: "en", namespace: "admin.venues.print" }),
    getTranslations({ locale: "ko", namespace: "admin.venues.print" }),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <PrintButton />
      </div>
      <article
        className="mx-auto flex w-full max-w-md flex-col items-center gap-4 rounded-card border border-border bg-surface p-8 text-center break-inside-avoid print:border-0"
        data-testid="venue-qr-card"
      >
        <p className="text-title-lg font-extrabold text-ink">{tCommon("appName")}</p>
        <VenueQr matrix={qr} label={tVenues("qr.previewLabel", { name: venue.nameEn ?? venue.nameKo })} className="w-full max-w-80" />
        <div className="flex flex-col gap-1" lang="en">
          <p className="text-title text-ink">{en("heading")}</p>
          <p className="text-body text-ink">{en("body")}</p>
        </div>
        <div className="flex flex-col gap-1" lang="ko">
          <p className="text-title text-ink">{ko("heading")}</p>
          <p className="text-body text-ink">{ko("body")}</p>
        </div>
        <p className="flex flex-col text-body-sm text-muted-foreground">
          <span lang="ko">{venue.nameKo}</span>
          {venue.nameEn ? <span lang="en">{venue.nameEn}</span> : null}
        </p>
      </article>
    </div>
  );
}
