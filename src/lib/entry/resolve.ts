import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import type { Database } from "@/types/database";
import { CONTEXT_COOKIE, parseFeedContext, type FeedContext } from "./context";

/** 쿠키가 없으면 로그인 사용자의 current_hotel_id를 쓴다(다른 기기에서 들어온 경우). */
export async function resolveFeedContext(supabase: SupabaseClient<Database>): Promise<FeedContext | null> {
  const fromCookie = parseFeedContext((await cookies()).get(CONTEXT_COOKIE)?.value);
  if (fromCookie) return fromCookie;

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return null;
  const { data } = await supabase.from("users").select("current_hotel_id").eq("id", userId).maybeSingle();
  return data?.current_hotel_id ? { kind: "hotel", hotelId: data.current_hotel_id } : null;
}
