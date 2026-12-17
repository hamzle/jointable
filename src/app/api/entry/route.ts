import { NextResponse, type NextRequest } from "next/server";
import {
  CONTEXT_COOKIE,
  CONTEXT_MAX_AGE_SECONDS,
  HOTEL_QUERY_PARAM,
  serializeFeedContext,
} from "@/lib/entry/context";
import { applyHotelEntry } from "@/lib/entry/hotel-entry";
import { createClient } from "@/lib/supabase/server";

/**
 * 호텔 로비 QR 진입(04 S0). proxy가 `/?h=<code>`를 이 경로로 rewrite한다(주소창은 그대로).
 * 숙소 컨텍스트를 쿠키에 담고 쿼리 없는 `/`로 보낸다. 잘못된 코드면 숙소 컨텍스트를 지운다.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get(HOTEL_QUERY_PARAM);

  const target = new URL("/", request.nextUrl.origin);
  for (const [key, value] of request.nextUrl.searchParams) {
    if (key !== HOTEL_QUERY_PARAM) target.searchParams.append(key, value);
  }

  const supabase = await createClient();
  const result = await applyHotelEntry(supabase, code);

  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "private, no-store");
  if (result.kind === "hotel") {
    response.cookies.set(CONTEXT_COOKIE, serializeFeedContext({ kind: "hotel", hotelId: result.hotelId }), {
      path: "/",
      maxAge: CONTEXT_MAX_AGE_SECONDS,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
  } else {
    response.cookies.delete(CONTEXT_COOKIE);
  }
  return response;
}
