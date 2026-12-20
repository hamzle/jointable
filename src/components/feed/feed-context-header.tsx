import { MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { areaLabel } from "@/lib/entry/context";
import { resolveFeedContext } from "@/lib/entry/resolve";
import type { Locale } from "@/lib/i18n/routing";
import { cachedAreas, cachedHotel, MasterDataError, type MasterArea } from "@/lib/master/cache";
import { createClient } from "@/lib/supabase/server";
import { AreaPicker } from "./area-picker";
import { log } from "@/lib/log";

/**
 * 피드 머리(04 S0): 숙소 컨텍스트가 있으면 "Near {hotel}, {area}", 없으면 지역 선택.
 * 쿠키를 읽으므로 페이지에서 Suspense로 감싼다.
 */
export async function FeedContextHeader({ locale }: { locale: Locale }) {
  // 요청 시점에만 렌더한다(세션 확인이 현재 시각을 읽는다)
  await connection();
  const supabase = await createClient();
  const context = await resolveFeedContext(supabase);
  const t = await getTranslations({ locale, namespace: "feed.context" });

  if (context?.kind === "hotel") {
    // 숙소 이름·지역은 마스터 데이터 캐시(JT-905)
    const hotel = await cachedHotel(context.hotelId).catch((error: unknown) => {
      log.error("feed", "hotel context lookup failed", { code: error instanceof MasterDataError ? error.code : undefined });
      return null;
    });
    if (hotel?.area) {
      return (
        <p className="flex min-h-11 items-center gap-2 text-title" data-testid="feed-context">
          <MapPin {...ICON_PROPS} className="size-5 shrink-0 text-soju-700" />
          {t("near", { hotel: hotel.name, area: areaLabel(hotel.area, locale) })}
        </p>
      );
    }
    // 숙소가 비활성화됐거나 조회에 실패하면 지역 선택으로 대체한다
  }

  let areas: MasterArea[];
  try {
    areas = await cachedAreas();
  } catch (error) {
    log.error("feed", "areas lookup failed", { code: error instanceof MasterDataError ? error.code : undefined });
    return null;
  }

  return (
    <section aria-labelledby="area-picker-title" className="flex flex-col gap-2">
      <h2 id="area-picker-title" className="text-body text-muted-foreground">
        {t("pickArea")}
      </h2>
      <AreaPicker
        label={t("areaLabel")}
        options={areas.map((area) => ({ value: area.code, label: areaLabel(area, locale) }))}
        selected={context?.kind === "area" ? context.areaCode : null}
      />
    </section>
  );
}
