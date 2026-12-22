import { z } from "zod";

/**
 * 알림 한 줄의 표시(04 S7 표, JT-601). 저장된 payload는 id만 담으므로 제목·장소 이름은 따로 읽어 넣는다(ctx).
 * 알 수 없는 타입이나 읽을 수 없는 payload는 일반 문구(unknown)로 보여 주고 이동하지 않는다.
 */
export const NOTIFICATION_TYPES = [
  "slot_confirmed",
  "slot_unconfirmed",
  "slot_auto_cancelled",
  "slot_cancelled",
  "host_promoted",
  "reminder",
  "venue_request_approved",
  "venue_request_rejected",
  "venue_request_expired",
  "social_verification_approved",
  "social_verification_rejected",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type NotificationRow = {
  id: string;
  type: string;
  payload: unknown;
  read_at: string | null;
  created_at: string;
};

export type SlotInfo = { title: string; min: number; joined: number; group: string; start: string };

export type NotificationContext = {
  slots: ReadonlyMap<string, SlotInfo>;
  venues: ReadonlyMap<string, string>;
  /** venue_requests.place_name */
  requests: ReadonlyMap<string, string>;
};

export type NotificationHref = "/" | "/my" | "/me/trust" | "/slots/new" | `/slots/${string}`;

export type NotificationView = {
  id: string;
  type: NotificationType | "unknown";
  /** 문구 값. title이 null이면 화면이 "your table/group"으로 대신한다(모임을 읽을 수 없을 때) */
  values: {
    title: string | null;
    group: string;
    n: number;
    venue: string | null;
    place: string | null;
    /** SNS 플랫폼 코드(JT-502). 문구가 select로 이름을 고른다. 모르면 "other" */
    platform: string;
    /** 모임 시작 시각(ISO). 리마인더(I-7) 문구가 서울 시각 "18:30"으로 보인다. 모임을 읽을 수 없으면 null */
    start: string | null;
  };
  href: NotificationHref | null;
  unread: boolean;
  createdAt: string;
};

const DEFAULT_GROUP = "dining";
const slotPayload = z.object({ slot_id: z.guid() });
const requestPayload = z.object({ request_id: z.guid() });
const approvedPayload = z.object({ request_id: z.guid(), venue_id: z.guid() });
const verificationPayload = z.object({ request_id: z.guid(), platform: z.string() });

function isKnown(type: string): type is NotificationType {
  return (NOTIFICATION_TYPES as readonly string[]).includes(type);
}

/** payload에서 함께 읽어야 할 id들 */
export function referencedIds(rows: readonly Pick<NotificationRow, "payload">[]) {
  const slots = new Set<string>();
  const venues = new Set<string>();
  const requests = new Set<string>();
  for (const row of rows) {
    const slot = slotPayload.safeParse(row.payload);
    if (slot.success) slots.add(slot.data.slot_id);
    // SNS 인증 알림의 request_id는 장소 요청이 아니다
    const request = verificationPayload.safeParse(row.payload).success ? null : requestPayload.safeParse(row.payload);
    if (request?.success) requests.add(request.data.request_id);
    const approved = approvedPayload.safeParse(row.payload);
    if (approved.success) venues.add(approved.data.venue_id);
  }
  return { slots: [...slots], venues: [...venues], requests: [...requests] };
}

export function notificationView(row: NotificationRow, ctx: NotificationContext): NotificationView {
  const base = {
    id: row.id,
    unread: row.read_at === null,
    createdAt: row.created_at,
  };
  const empty = { title: null, group: DEFAULT_GROUP, n: 0, venue: null, place: null, platform: "other", start: null };
  const unknown: NotificationView = { ...base, type: "unknown", values: empty, href: null };
  if (!isKnown(row.type)) return unknown;
  const type = row.type;

  switch (type) {
    case "slot_confirmed":
    case "slot_unconfirmed":
    case "slot_auto_cancelled":
    case "slot_cancelled":
    case "host_promoted":
    case "reminder": {
      const parsed = slotPayload.safeParse(row.payload);
      if (!parsed.success) return unknown;
      const slotId = parsed.data.slot_id;
      const slot = ctx.slots.get(slotId);
      // 확정 유지에 필요한 인원은 저장되지 않아 지금 값으로 계산한다(최소 1)
      const n = slot ? Math.max(slot.min - slot.joined, 1) : 1;
      const href: NotificationHref =
        // 취소된 모임은 피드로(다른 모임 찾기). slot_cancelled는 운영자 강제 취소(JT-804), 사유는 알리지 않는다
        type === "slot_auto_cancelled" || type === "slot_cancelled" ? "/" : type === "reminder" ? "/my" : `/slots/${slotId}`;
      return {
        ...base,
        type,
        values: { ...empty, title: slot?.title ?? null, group: slot?.group ?? DEFAULT_GROUP, n, start: slot?.start ?? null },
        href,
      };
    }
    case "venue_request_approved": {
      const parsed = approvedPayload.safeParse(row.payload);
      if (!parsed.success) return unknown;
      return { ...base, type, values: { ...empty, venue: ctx.venues.get(parsed.data.venue_id) ?? null }, href: "/slots/new" };
    }
    case "venue_request_rejected":
    case "venue_request_expired": {
      const parsed = requestPayload.safeParse(row.payload);
      if (!parsed.success) return unknown;
      return { ...base, type, values: { ...empty, place: ctx.requests.get(parsed.data.request_id) ?? null }, href: "/my" };
    }
    case "social_verification_approved":
    case "social_verification_rejected": {
      // 결과와 다음 할 일(거절 사유, 다시 요청)은 신뢰 인증 화면이 보여 준다
      const parsed = verificationPayload.safeParse(row.payload);
      if (!parsed.success) return unknown;
      return { ...base, type, values: { ...empty, platform: parsed.data.platform }, href: "/me/trust" };
    }
  }
}
