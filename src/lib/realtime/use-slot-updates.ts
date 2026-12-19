"use client";

import * as React from "react";
import { z } from "zod";

import { useRouter } from "@/lib/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * 모임(slots)의 UPDATE 구독(CLAUDE.md 10절). participants는 구독하지 않는다(RLS로 타인 행이 안 보인다).
 * 값(joined_count, status, checked_in_count)은 화면 표시용이다. 판단은 항상 RPC가 한다.
 * 구독이 끊겼다 다시 붙거나 브라우저가 다시 온라인이 되면 서버 컴포넌트를 다시 조회해(router.refresh) 놓친 변경을 맞춘다.
 */
export const slotChangeSchema = z.object({
  id: z.guid(),
  joined_count: z.number().int(),
  status: z.string(),
  // 체크인 인원(JT-406). 마이그레이션 전 행에는 없을 수 있어 선택값
  checked_in_count: z.number().int().optional(),
});
export type SlotChange = z.infer<typeof slotChangeSchema>;

export type LiveStatus = "connecting" | "subscribed" | "lost";

const LOST_STATUSES = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

export function useSlotUpdates(ids: readonly string[], onChange: (change: SlotChange) => void): LiveStatus {
  const router = useRouter();
  const [live, setLive] = React.useState<LiveStatus>("connecting");
  const handle = React.useEffectEvent((raw: unknown) => {
    const parsed = slotChangeSchema.safeParse(raw);
    if (parsed.success) onChange(parsed.data);
  });
  const resync = React.useEffectEvent(() => router.refresh());

  const idsKey = [...ids].sort().join(",");
  React.useEffect(() => {
    if (!idsKey) return;
    const supabase = createClient();
    let lost = false;
    const filter = idsKey.includes(",") ? `id=in.(${idsKey})` : `id=eq.${idsKey}`;
    const channel = supabase
      // 이름은 효과 실행마다 고유하게: 같은 이름을 닫자마자 다시 열면(StrictMode 등) 늦게 온 leave가 새 구독을 닫는다
      .channel(`slots:${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "slots", filter }, (payload) =>
        handle(payload.new),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("subscribed");
          if (lost) resync();
          lost = false;
        } else if (LOST_STATUSES.has(status)) {
          lost = true;
          setLive("lost");
        }
      });

    const onOnline = () => resync();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      void supabase.removeChannel(channel);
    };
  }, [idsKey]);

  return live;
}
