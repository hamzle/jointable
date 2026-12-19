"use client";

import * as React from "react";

import { unreadNotificationCount } from "@/lib/notifications/read";
import { useNotificationChanges } from "@/lib/realtime/use-notification-changes";
import { createClient } from "@/lib/supabase/client";

/**
 * 탭바 알림 배지의 읽지 않은 수(JT-601). 로그인 사용자만 센다(본인 행, RLS).
 * 내 알림이 추가되거나 읽음으로 바뀌면(Realtime) 다시 센다. 표시용이며 실패하면 배지를 숨긴다(null).
 */
export function useUnreadCount(): number | null {
  const [userId, setUserId] = React.useState<string | null>(null);
  const [count, setCount] = React.useState<number | null>(null);

  React.useEffect(() => {
    let supabase: ReturnType<typeof createClient>;
    try {
      supabase = createClient();
    } catch {
      return; // Supabase 환경변수가 없는 환경(일부 테스트)
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUserId(data.session?.user.id ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUserId(session?.user.id ?? null);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const refresh = React.useCallback(async (id: string) => {
    const next = await unreadNotificationCount(createClient(), id);
    setCount(next);
  }, []);

  React.useEffect(() => {
    if (!userId) return;
    let active = true;
    void unreadNotificationCount(createClient(), userId).then((next) => {
      if (active) setCount(next);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  useNotificationChanges(userId, () => {
    if (userId) void refresh(userId);
  });

  return userId ? count : null;
}
