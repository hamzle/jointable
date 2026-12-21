import { Gift } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import type { AdminBenefit, AdminVenue, AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import type { QrMatrix } from "@/lib/qr/print";
import { BenefitForm, EMPTY_BENEFIT, type BenefitFormValues } from "./benefit-form";
import { RotateQrForm } from "./rotate-qr-form";
import { StaffPinForm } from "./staff-pin-form";
import { VenueActivePill } from "./venue-active-pill";
import { VenueForm } from "./venue-form";
import { VenueQr } from "./venue-qr";

const linkClass = "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline";

function benefitValues(benefit: AdminBenefit): BenefitFormValues {
  return {
    text: { en: benefit.text.en ?? "", ko: benefit.text.ko ?? "", ja: benefit.text.ja ?? "", zh: benefit.text.zh ?? "" },
    minCheckedIn: String(benefit.minCheckedIn),
    validFrom: benefit.validFrom ?? "",
    validTo: benefit.validTo ?? "",
    active: benefit.active,
  };
}

/**
 * 제휴 장소 상세(JT-807): 왼쪽 장소 정보·혜택, 오른쪽 QR 코드·직원 PIN(넓은 화면).
 * QR 그림은 서버가 만든 행렬만 받는다. qr가 null이면 키가 없는 장소다(재발급하면 생긴다).
 */
export async function VenueDetailView({
  venue,
  areas,
  qr,
}: {
  venue: AdminVenue;
  areas: AreaOption[];
  qr: QrMatrix | null;
}) {
  const t = await getTranslations("admin.venues");
  const name = venue.nameEn ?? venue.nameKo;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg text-ink" lang="ko">
          {venue.nameKo}
        </h1>
        <VenueActivePill active={venue.active} />
      </div>
      <p className="-mt-4 text-body-sm text-muted-foreground" data-testid="venue-upcoming">
        {t("upcoming", { count: venue.upcomingTables })}
      </p>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <VenueForm
            venueId={venue.id}
            areas={areas}
            initial={{
              nameKo: venue.nameKo,
              nameEn: venue.nameEn ?? "",
              venueType: venue.venueType,
              areaCode: venue.areaCode,
              address: venue.address,
              latitude: String(venue.latitude),
              longitude: String(venue.longitude),
              officialUrl: venue.officialUrl ?? "",
              maxConcurrentSlots: String(venue.maxConcurrentSlots),
              active: venue.active,
            }}
          />

          <section className="flex flex-col gap-3" aria-labelledby="venue-benefits-title" data-testid="venue-benefits">
            <div className="flex flex-col gap-1">
              <h2 id="venue-benefits-title" className="text-title text-ink">
                {t("benefits.title")}
              </h2>
              <p className="text-body-sm text-muted-foreground">{t("benefits.description")}</p>
            </div>
            {venue.benefits.length === 0 ? <EmptyState icon={Gift} title={t("benefits.empty")} /> : null}
            {venue.benefits.map((benefit, index) => (
              <BenefitForm
                key={benefit.id}
                venueId={venue.id}
                benefitId={benefit.id}
                initial={benefitValues(benefit)}
                title={t("benefits.editTitle", { number: index + 1 })}
              >
                {benefit.active ? null : <p className="text-caption text-ink">{t("benefits.inactive")}</p>}
                <p className="text-caption text-muted-foreground" data-testid="benefit-usage">
                  {t("benefits.usage", { issued: benefit.issued, redeemed: benefit.redeemed })}
                </p>
              </BenefitForm>
            ))}
            <BenefitForm venueId={venue.id} initial={EMPTY_BENEFIT} title={t("benefits.newTitle")} />
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <section
            className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-4"
            aria-labelledby="venue-qr-title"
            data-testid="venue-qr-section"
          >
            <h2 id="venue-qr-title" className="text-title text-ink">
              {t("qr.title")}
            </h2>
            <p className="text-body-sm text-muted-foreground">{t("qr.description")}</p>
            {qr ? (
              <>
                <VenueQr matrix={qr} label={t("qr.previewLabel", { name })} className="size-48 self-center" />
                {/* 내려받기는 Route Handler가 운영자를 다시 확인하고 SVG 파일을 돌려준다 */}
                <a href={`/api/admin/venues/${venue.id}/qr`} download className={linkClass} data-testid="venue-qr-download">
                  {t("qr.download")}
                </a>
                <Link href={`/admin/venues/${venue.id}/qr`} className={linkClass}>
                  {t("qr.print")}
                </Link>
              </>
            ) : (
              <p className="text-body-sm text-ink">{t("qr.missing")}</p>
            )}
            <RotateQrForm venueId={venue.id} />
          </section>
          <StaffPinForm venueId={venue.id} pinSet={venue.pinSet} />
        </div>
      </div>
    </div>
  );
}
