import "server-only";

import type { Db } from "@/lib/rpc/call";
import {
  notificationView,
  referencedIds,
  type NotificationContext,
  type NotificationRow,
  type NotificationView,
  type SlotInfo,
} from "./view";

export class NotificationsLoadError extends Error {
  constructor(readonly code: string | undefined) {
    super("notifications load failed");
  }
}

/** 최근 알림 수. 오래된 알림은 보이지 않는다 */
export const NOTIFICATION_LIMIT = 50;
const DEFAULT_GROUP = "dining";

/**
 * 내 알림(본인 행, RLS)과 문구에 필요한 모임 제목·장소 이름·요청 장소 이름을 사용자 세션으로 읽는다.
 * 읽을 수 없는 행(RLS로 가려진 장소 등)은 문구에서 빠진다.
 */
export async function loadNotifications(db: Db, { userId, locale }: { userId: string; locale: string }): Promise<NotificationView[]> {
  const { data, error } = await db
    .from("notifications")
    .select("id, type, payload, read_at, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(NOTIFICATION_LIMIT);
  if (error) throw new NotificationsLoadError(error.code);

  const ctx = await loadNotificationContext(db, data, locale);
  return data.map((row) => notificationView(row, ctx));
}

/**
 * 문구에 필요한 모임 제목·장소 이름·요청 장소 이름. 사용자 세션이면 RLS 범위만, service role(이메일 발송)이면 전부 읽는다.
 */
export async function loadNotificationContext(
  db: Db,
  rows: readonly Pick<NotificationRow, "payload">[],
  locale: string,
): Promise<NotificationContext> {
  const ids = referencedIds(rows);
  const [slots, venues, requests] = await Promise.all([
    ids.slots.length
      ? db
          .from("slots")
          .select("id, title, min_participants, joined_count, start_time, activity_categories(group_code)")
          .in("id", ids.slots)
      : null,
    ids.venues.length ? db.from("venues").select("id, name_ko, name_en").in("id", ids.venues) : null,
    ids.requests.length ? db.from("venue_requests").select("id, place_name").in("id", ids.requests) : null,
  ]);
  for (const result of [slots, venues, requests]) if (result?.error) throw new NotificationsLoadError(result.error.code);

  return {
    slots: new Map(
      (slots?.data ?? []).map((s): [string, SlotInfo] => [
        s.id,
        {
          title: s.title,
          min: s.min_participants,
          joined: s.joined_count,
          group: s.activity_categories?.group_code ?? DEFAULT_GROUP,
          start: s.start_time,
        },
      ]),
    ),
    venues: new Map((venues?.data ?? []).map((v) => [v.id, locale === "ko" ? v.name_ko : (v.name_en ?? v.name_ko)])),
    requests: new Map((requests?.data ?? []).map((r) => [r.id, r.place_name])),
  };
}
