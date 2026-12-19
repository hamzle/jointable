"use client";

import * as React from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * 내 알림(notifications)의 추가·읽음 변경 구독(02 7절 실시간). RLS로 본인 행만 온다.
 * 값은 쓰지 않고 "바뀌었다"만 알린다. 받는 쪽이 다시 읽는다(제목 등은 다른 표에서 읽어야 하므로).
 * 구독이 끊겼다 다시 붙거나 다시 온라인이 되면 놓친 변경을 맞추려고 한 번 더 알린다.
 */
export type NotificationLive = "idle" | "connecting" | "subscribed" | "lost";

const LOST_STATUSES = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

export function useNotificationChanges(userId: string | null, onChange: () => void): NotificationLive {
  const [live, setLive] = React.useState<NotificationLive>("idle");
  const notify = React.useEffectEvent(() => onChange());

  React.useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    let lost = false;
    const channel = supabase
      .channel(`notifications:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () =>
        notify(),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("subscribed");
          if (lost) notify();
          lost = false;
        } else if (LOST_STATUSES.has(status)) {
          lost = true;
          setLive("lost");
        }
      });
    const onOnline = () => notify();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  return userId ? live : "idle";
}
