import { MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { areaLabel, CONTEXT_COOKIE, parseFeedContext, type FeedContext } from "@/lib/entry/context";
import type { Locale } from "@/lib/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { AreaPicker } from "./area-picker";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** 쿠키가 없으면 로그인 사용자의 current_hotel_id를 쓴다(다른 기기에서 들어온 경우). */
async function resolveContext(supabase: Supabase): Promise<FeedContext | null> {
  const fromCookie = parseFeedContext((await cookies()).get(CONTEXT_COOKIE)?.value);
  if (fromCookie) return fromCookie;

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return null;
  const { data } = await supabase.from("users").select("current_hotel_id").eq("id", userId).maybeSingle();
  return data?.current_hotel_id ? { kind: "hotel", hotelId: data.current_hotel_id } : null;
}

/**
 * 피드 머리(04 S0): 숙소 컨텍스트가 있으면 "Near {hotel}, {area}", 없으면 지역 선택.
 * 쿠키를 읽으므로 페이지에서 Suspense로 감싼다.
 */
export async function FeedContextHeader({ locale }: { locale: Locale }) {
  // 요청 시점에만 렌더한다(세션 확인이 현재 시각을 읽는다)
  await connection();
  const supabase = await createClient();
  const context = await resolveContext(supabase);
  const t = await getTranslations({ locale, namespace: "feed.context" });

  if (context?.kind === "hotel") {
    const { data: hotel, error } = await supabase
      .from("hotels")
      .select("name, areas(label_ko, label_en)")
      .eq("id", context.hotelId)
      .maybeSingle();
    if (error) console.error("[feed] hotel context lookup failed", error.code);
    if (hotel?.areas) {
      return (
        <p className="flex min-h-11 items-center gap-2 text-title" data-testid="feed-context">
          <MapPin {...ICON_PROPS} className="size-5 shrink-0 text-soju-700" />
          {t("near", { hotel: hotel.name, area: areaLabel(hotel.areas, locale) })}
        </p>
      );
    }
    // 숙소가 비활성화됐거나 조회에 실패하면 지역 선택으로 대체한다
  }

  const { data: areas, error } = await supabase
    .from("areas")
    .select("code, label_ko, label_en")
    .order("code");
  if (error) {
    console.error("[feed] areas lookup failed", error.code);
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
