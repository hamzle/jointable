import type { Db } from "@/lib/rpc/call";

/**
 * 알림 읽음 처리(02 7절: notifications는 본인 행의 read_at만 갱신할 수 있다. 칸 단위 GRANT + RLS).
 * 이미 읽은 알림은 건드리지 않는다. 실패는 화면에서 다시 시도할 수 있게 true/false로만 알린다.
 */
export async function markNotificationRead(db: Db, id: string): Promise<boolean> {
  const { error } = await db
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
  return !error;
}

export async function markAllNotificationsRead(db: Db, userId: string): Promise<boolean> {
  const { error } = await db
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);
  return !error;
}

/** 읽지 않은 알림 수(탭바 배지) */
export async function unreadNotificationCount(db: Db, userId: string): Promise<number | null> {
  const { count, error } = await db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  return error ? null : (count ?? 0);
}
