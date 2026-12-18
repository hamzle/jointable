"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { CardActionButton } from "@/components/slot/card-action-button";
import { TableMeter, meterText, type MeterParticipant } from "@/components/slot/table-meter";
import { WomenOnlyTag } from "@/components/slot/women-only-tag";
import { StatusPill, type PillStatus } from "@/components/ui/status-pill";
import { useSlotUpdates, type SlotChange } from "@/lib/realtime/use-slot-updates";
import type { FeedViewer } from "@/lib/slot/card-action";
import { meterState } from "@/lib/slot/meter";
import { LeaveButton } from "./leave-button";

/**
 * 상세의 실시간 부분(04 S3): 상태·태그, 큰 미터, 하단 고정 행동 버튼이 같은 slots 구독 값을 쓴다.
 * 진행 중(open/confirmed/full)이 아니면(취소·완료) 행동 버튼을 그리지 않는다.
 */
export type LiveSlot = {
  id: string;
  status: string;
  joined: number;
  min: number;
  max: number;
  group: string;
  womenOnly: boolean;
  startTime: string;
  endTime: string;
  /** 무료 취소 마감. 지나서 나가면 늦은 취소(JT-210) */
  cancelDeadline: string;
  participants: MeterParticipant[];
};

const PILL_STATUSES: readonly string[] = ["open", "confirmed", "full", "cancelled"];
const ACTIVE_STATUSES: readonly string[] = ["open", "confirmed", "full"];

/** 공개 토글에 필요한 서버 값(JT-211). started는 서버가 렌더한 시각 기준 */
export type LiveSocial = { hasLink: boolean; started: boolean };

type LiveContextValue = {
  slot: LiveSlot;
  viewer: FeedViewer;
  social: LiveSocial;
  /** 참여 전 토글 값. "Join this table"이 join_slot(p_share_social)로 넘긴다 */
  shareBeforeJoin: boolean;
  setShareBeforeJoin: (share: boolean) => void;
};
const LiveContext = React.createContext<LiveContextValue | null>(null);

export function useDetailLive() {
  const value = React.useContext(LiveContext);
  if (!value) throw new Error("Detail live parts must be inside <DetailLiveProvider>");
  return value;
}

export function DetailLiveProvider({
  slot: initial,
  viewer,
  social,
  children,
}: {
  slot: LiveSlot;
  viewer: FeedViewer;
  social: LiveSocial;
  children: React.ReactNode;
}) {
  const tMeter = useTranslations("tableMeter");
  const [source, setSource] = React.useState(initial);
  const [slot, setSlot] = React.useState(initial);
  const [announcement, setAnnouncement] = React.useState("");
  // 서버가 다시 조회해 주면(참여 후 refresh, 재연결) 그 값으로 맞춘다
  if (source !== initial) {
    setSource(initial);
    setSlot(initial);
  }

  const ids = React.useMemo(() => [initial.id], [initial.id]);
  const live = useSlotUpdates(ids, (change: SlotChange) => {
    if (change.id !== slot.id || (change.joined_count === slot.joined && change.status === slot.status)) return;
    const next = { ...slot, joined: change.joined_count, status: change.status };
    setSlot(next);
    setAnnouncement(meterText(tMeter, meterState(next), next.group).label);
  });

  const [shareBeforeJoin, setShareBeforeJoin] = React.useState(false);
  const value = React.useMemo(
    () => ({ slot, viewer, social, shareBeforeJoin, setShareBeforeJoin }),
    [slot, viewer, social, shareBeforeJoin],
  );
  return (
    <LiveContext value={value}>
      <div className="contents" data-live={live}>
        {children}
      </div>
      <p aria-live="polite" className="sr-only" data-testid="detail-live">
        {announcement}
      </p>
    </LiveContext>
  );
}

export function LiveStatusRow() {
  const { slot } = useDetailLive();
  const { needed } = meterState(slot);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="detail-status">
      {PILL_STATUSES.includes(slot.status) ? <StatusPill status={slot.status as PillStatus} needed={needed} /> : null}
      {slot.womenOnly ? <WomenOnlyTag /> : null}
    </div>
  );
}

export function LiveMeter() {
  const { slot } = useDetailLive();
  return (
    <TableMeter
      joined={slot.joined}
      min={slot.min}
      max={slot.max}
      participants={slot.participants}
      group={slot.group}
      size="detail"
    />
  );
}

/**
 * 하단 고정 버튼. 취소·완료면 버튼 대신 한 줄 안내.
 * 참여 중(joined)이면 "Leave this table"(JT-210), 체크인했으면 나갈 수 없어 "You're in"(비활성)을 그대로 둔다.
 */
export function LiveAction() {
  const { slot, viewer, shareBeforeJoin } = useDetailLive();
  const t = useTranslations("slotDetail");
  if (!ACTIVE_STATUSES.includes(slot.status)) {
    return (
      <p className="py-3 text-center text-body-sm text-muted-foreground" data-testid="detail-closed">
        {slot.status === "cancelled" ? t("cancelled", { group: slot.group }) : t("ended", { group: slot.group })}
      </p>
    );
  }
  const mine = viewer.kind === "signedIn" ? viewer.bookings.find((b) => b.slotId === slot.id) : undefined;
  if (mine?.status === "joined") {
    return (
      <LeaveButton
        slotId={slot.id}
        group={slot.group}
        cancelDeadline={slot.cancelDeadline}
        hosting={mine.role === "host"}
        joined={slot.joined}
      />
    );
  }
  return (
    <CardActionButton
      slot={slot}
      group={slot.group}
      viewer={viewer}
      variant="primary"
      joinOptions={{ shareSocial: shareBeforeJoin }}
    />
  );
}
