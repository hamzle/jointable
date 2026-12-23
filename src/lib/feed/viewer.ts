import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Booking, FeedViewer } from "@/lib/slot/card-action";
import type { Database } from "@/types/database";
import { log } from "@/lib/log";

/**
 * 카드 버튼 판단에 쓰는 내 정보(04 S2): 본인 users 행의 성별, 본인 participants 중 활성(joined/checked_in) 일정.
 * 둘 다 RLS가 본인 행만 보여 준다. 읽기에 실패해도 피드는 보여 주고 판단은 서버(RPC)에 맡긴다.
 */
export async function loadFeedViewer(db: SupabaseClient<Database>, now: Date): Promise<FeedViewer> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "signedOut" };

  const [profileRes, bookingsRes] = await Promise.all([
    db.from("users").select("gender").eq("id", userId).maybeSingle(),
    db
      .from("participants")
      .select("slot_id, role, status, share_social, slots(title, start_time, end_time, cancel_deadline)")
      .eq("user_id", userId)
      .in("status", ["joined", "checked_in"]),
  ]);
  if (profileRes.error) log.error("feed", "viewer profile lookup failed", { code: profileRes.error.code });
  if (bookingsRes.error) log.error("feed", "viewer bookings lookup failed", { code: bookingsRes.error.code });

  const bookings: Booking[] = (bookingsRes.data ?? []).flatMap((row) =>
    row.slots && Date.parse(row.slots.end_time) > now.getTime()
      ? [
          {
            slotId: row.slot_id,
            title: row.slots.title,
            startTime: row.slots.start_time,
            endTime: row.slots.end_time,
            role: row.role,
            status: row.status,
            shareSocial: row.share_social,
            cancelDeadline: row.slots.cancel_deadline,
          },
        ]
      : [],
  );
  return { kind: "signedIn", gender: profileRes.data?.gender ?? null, bookings };
}
