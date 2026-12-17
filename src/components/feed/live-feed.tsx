"use client";

import { ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { z } from "zod";

import { SlotCard, type SlotCardData } from "@/components/slot/slot-card";
import { CardActionButton } from "@/components/slot/card-action-button";
import { meterText } from "@/components/slot/table-meter";
import { ICON_PROPS } from "@/components/ui/icon";
import { sortFeed } from "@/lib/feed/sort";
import { useRouter } from "@/lib/i18n/navigation";
import type { FeedViewer } from "@/lib/slot/card-action";
import { meterState } from "@/lib/slot/meter";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * 피드 실시간 갱신(04 S2 실시간, CLAUDE.md 10절).
 * - slots의 UPDATE만 구독한다(joined_count, status). participants는 구독하지 않는다(RLS로 타인 행이 안 보인다).
 * - 자리 수가 바뀌면 TableMeter가 새 접시 전환을 하고, 바뀐 내용을 aria-live로 알린다.
 * - 순서가 바뀌어야 할 때 사용자가 스크롤 중이면 그대로 두고 "New updates" 칩을 띄운다. 칩을 누르면 재정렬한다.
 * - 구독이 끊겼다 다시 붙거나 브라우저가 다시 온라인이 되면 서버 컴포넌트를 다시 조회해 상태를 맞춘다.
 * 실시간 값은 화면 표시용이다. 참여 가능 여부는 항상 RPC가 판단한다.
 */
const slotChangeSchema = z.object({
  id: z.guid(),
  joined_count: z.number().int(),
  status: z.string(),
});

/** 이 거리(px) 안에서 멈춰 있으면 "스크롤 중이 아님"으로 보고 바로 재정렬한다 */
const TOP_TOLERANCE_PX = 8;
/** 마지막 스크롤 뒤 이 시간 안이면 스크롤 중으로 본다 */
const SCROLL_IDLE_MS = 1000;

const LOST_STATUSES = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

function sameOrder(a: readonly SlotCardData[], b: readonly SlotCardData[]) {
  return a.length === b.length && a.every((slot, index) => slot.id === b[index]?.id);
}

export function LiveFeed({
  slots: initial,
  now,
  viewer,
}: {
  slots: SlotCardData[];
  now: string;
  viewer: FeedViewer;
}) {
  const t = useTranslations("feed.live");
  const tMeter = useTranslations("tableMeter");
  const router = useRouter();

  // 서버가 새로 조회해 주면(필터 변경, 재연결 후 refresh) 그 결과로 맞춘다
  const [source, setSource] = React.useState(initial);
  const [slots, setSlots] = React.useState(initial);
  const [stale, setStale] = React.useState(false);
  const [announcement, setAnnouncement] = React.useState("");
  // 구독 상태(테스트와 디버깅용 data-live 속성)
  const [live, setLive] = React.useState<"connecting" | "subscribed" | "lost">("connecting");
  if (source !== initial) {
    setSource(initial);
    setSlots(initial);
    setStale(false);
  }

  const slotsRef = React.useRef(slots);
  React.useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);

  const lastScrollAt = React.useRef(0);
  React.useEffect(() => {
    const onScroll = () => {
      lastScrollAt.current = Date.now();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const applyChange = React.useEffectEvent((raw: unknown) => {
    const parsed = slotChangeSchema.safeParse(raw);
    if (!parsed.success) return;
    const change = parsed.data;
    const current = slotsRef.current;
    const before = current.find((slot) => slot.id === change.id);
    if (!before || (before.joined === change.joined_count && before.status === change.status)) return;

    const updated = { ...before, joined: change.joined_count, status: change.status };
    const next = current.map((slot) => (slot.id === change.id ? updated : slot));
    const sorted = sortFeed(next);
    const userIsScrolling =
      window.scrollY > TOP_TOLERANCE_PX || Date.now() - lastScrollAt.current < SCROLL_IDLE_MS;

    if (sameOrder(sorted, next)) {
      setSlots(next);
    } else if (userIsScrolling) {
      setSlots(next);
      setStale(true);
    } else {
      setSlots(sorted);
      setStale(false);
    }
    slotsRef.current = next;
    const { label } = meterText(tMeter, meterState(updated), updated.group);
    setAnnouncement(t("announce", { title: updated.title, seats: label }));
  });

  const resync = React.useEffectEvent(() => router.refresh());

  const idsKey = React.useMemo(() => initial.map((slot) => slot.id).sort().join(","), [initial]);
  React.useEffect(() => {
    if (!idsKey) return;
    const supabase = createClient();
    let lost = false;
    const channel = supabase
      // 이름은 효과 실행마다 고유하게: 같은 이름을 닫자마자 다시 열면(StrictMode 등) 늦게 온 leave가 새 구독을 닫는다
      .channel(`feed:${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "slots", filter: `id=in.(${idsKey})` },
        (payload) => applyChange(payload.new),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLive("subscribed");
          // 끊긴 동안 놓친 변경을 서버 조회로 맞춘다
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

  const listRef = React.useRef<HTMLUListElement>(null);
  const showUpdates = () => {
    setSlots((current) => sortFeed(current));
    setStale(false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    listRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    listRef.current?.focus({ preventScroll: true });
  };

  const nowDate = React.useMemo(() => new Date(now), [now]);

  return (
    <div className="flex flex-col gap-3" data-live={live}>
      <p aria-live="polite" className="sr-only" data-testid="feed-live">
        {announcement}
      </p>
      {stale ? (
        <div className="sticky top-2 z-20 flex justify-center">
          <button
            type="button"
            onClick={showUpdates}
            className={cn(
              "inline-flex h-11 items-center gap-1.5 rounded-chip bg-indigo-600 px-4 text-label text-primary-foreground shadow-toast",
              "motion-safe:animate-fade-in",
            )}
          >
            <ArrowUp {...ICON_PROPS} className="size-4" />
            {t("newUpdates")}
          </button>
        </div>
      ) : null}
      <ul ref={listRef} tabIndex={-1} className="flex scroll-mt-4 flex-col gap-3 outline-none" data-testid="feed-list">
        {slots.map((slot) => (
          <li key={slot.id}>
            <SlotCard slot={slot} now={nowDate} action={<CardActionButton slot={slot} group={slot.group} viewer={viewer} />} />
          </li>
        ))}
      </ul>
    </div>
  );
}
