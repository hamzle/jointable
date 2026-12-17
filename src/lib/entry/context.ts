import { z } from "zod";

/**
 * 피드 컨텍스트(04 S0): 호텔 로비 QR로 들어온 숙소, 또는 사용자가 고른 지역.
 * 화면 표시(피드 머리, 지역 필터)에만 쓰는 쿠키다. 사용자가 바꿀 수 있으므로 권한 판단에 쓰지 않는다.
 * 로그인 사용자는 서버가 users.current_hotel_id도 갱신한다(/api/entry).
 */
export const CONTEXT_COOKIE = "jt_ctx";
/** 여행 기간을 덮도록 30일. 파일럿에서 조정할 수 있다. */
export const CONTEXT_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const HOTEL_QUERY_PARAM = "h";

export const feedContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hotel"), hotelId: z.guid() }),
  z.object({ kind: z.literal("area"), areaCode: z.string().regex(/^[a-z0-9_]{1,40}$/) }),
]);
export type FeedContext = z.infer<typeof feedContextSchema>;

/** 로비 QR 코드 형식. 형식이 틀리면 DB를 조회하지 않는다. */
export const hotelCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** 쿠키 값(JSON). 인코딩은 쓰는 쪽이 한다(Next cookies API는 자동, document.cookie는 직접). */
export function serializeFeedContext(context: FeedContext): string {
  return JSON.stringify(feedContextSchema.parse(context));
}

export function parseFeedContext(raw: string | undefined | null): FeedContext | null {
  if (!raw) return null;
  try {
    const parsed = feedContextSchema.safeParse(JSON.parse(decodeURIComponent(raw)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 브라우저에서 지역을 고를 때 쓴다. */
export function saveAreaContext(areaCode: string): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONTEXT_COOKIE}=${encodeURIComponent(serializeFeedContext({ kind: "area", areaCode }))}; Path=/; Max-Age=${CONTEXT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

/** 지역 이름은 DB에 ko·en만 있다. 그 밖의 로케일은 en으로 보인다. */
export function areaLabel(area: { label_ko: string; label_en: string }, locale: string): string {
  return locale === "ko" ? area.label_ko : area.label_en;
}
