import { getTranslations } from "next-intl/server";

import type { AdminHotel, LobbyQr } from "@/lib/admin/hotels";
import type { WalkTimeRow } from "@/lib/admin/walk-times";
import type { AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import { HotelForm } from "./hotel-form";
import { RotateHotelCodeForm } from "./rotate-hotel-code-form";
import { VenueActivePill } from "./venue-active-pill";
import { VenueQr } from "./venue-qr";
import { WalkTimesSection } from "./walk-times-section";

const linkClass = "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline";

/**
 * 숙소 상세(JT-809): 왼쪽 숙소 정보와 도보 시간(JT-808), 오른쪽 로비 QR(넓은 화면).
 * qr가 null이면 서버에 APP_URL이 없어 인쇄할 주소를 만들 수 없다.
 */
export async function HotelDetailView({
  hotel,
  areas,
  qr,
  walkTimes,
}: {
  hotel: AdminHotel;
  areas: AreaOption[];
  qr: LobbyQr | null;
  /** null이면 읽지 못함 */
  walkTimes: WalkTimeRow[] | null;
}) {
  const t = await getTranslations("admin.hotels");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg text-ink">{hotel.name}</h1>
        <VenueActivePill active={hotel.active} />
      </div>
      <ul className="-mt-4 flex flex-col gap-1 text-body-sm text-muted-foreground">
        <li data-testid="hotel-guests">{t("guests", { count: hotel.guests })}</li>
        <li data-testid="hotel-walk-times">{t("walkTimes", { count: hotel.walkTimes })}</li>
      </ul>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <HotelForm
            hotelId={hotel.id}
            areas={areas}
            initial={{
              name: hotel.name,
              areaCode: hotel.areaCode,
              address: hotel.address,
              latitude: String(hotel.latitude),
              longitude: String(hotel.longitude),
              active: hotel.active,
            }}
          />
          <WalkTimesSection hotelId={hotel.id} rows={walkTimes} />
        </div>

        <section
          className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-surface p-4"
          aria-labelledby="hotel-qr-title"
          data-testid="hotel-qr-section"
        >
          <h2 id="hotel-qr-title" className="text-title text-ink">
            {t("qr.title")}
          </h2>
          <p className="text-body-sm text-muted-foreground">{t("qr.description")}</p>
          {hotel.active ? null : <p className="text-body-sm text-ink">{t("qr.inactive")}</p>}
          {qr ? (
            <>
              <VenueQr matrix={qr.matrix} label={t("qr.previewLabel", { name: hotel.name })} className="size-48 self-center" />
              <p className="flex flex-col gap-1 text-body-sm text-ink">
                <span className="text-label">{t("qr.url")}</span>
                <code className="break-all" data-testid="hotel-lobby-url">
                  {qr.url}
                </code>
              </p>
              {/* 내려받기는 Route Handler가 운영자를 다시 확인하고 SVG 파일을 돌려준다 */}
              <a href={`/api/admin/hotels/${hotel.id}/qr`} download className={linkClass} data-testid="hotel-qr-download">
                {t("qr.download")}
              </a>
              <Link href={`/admin/hotels/${hotel.id}/qr`} className={linkClass}>
                {t("qr.print")}
              </Link>
            </>
          ) : (
            <p className="text-body-sm text-ink" data-testid="hotel-qr-unconfigured">
              {t("qr.unconfigured")}
            </p>
          )}
          <RotateHotelCodeForm hotelId={hotel.id} />
        </section>
      </div>
    </div>
  );
}
