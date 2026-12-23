/**
 * 카드 행동 버튼 규칙(04 S2 표). 화면 표시용 판단이며 최종 판단은 join_slot RPC가 한다.
 * 우선순위: 이미 참여 → 마감 → Women only 비대상 → 내 일정과 겹침(Swap and join) → 비로그인 → 참여 가능.
 */
export type Booking = {
  slotId: string;
  title: string;
  startTime: string;
  endTime: string;
  role: string;
  /** 참가 상태(joined/checked_in). 체크인하면 나갈 수 없다(02 2.4). 서버의 겹침 응답처럼 모르면 생략 */
  status?: string;
  /** 이 모임에서 SNS 공개를 켰는지(participants.share_social, JT-211) */
  shareSocial?: boolean;
  /** 이 시각 뒤에 빠지면(나가기·교체) 늦은 취소다(slots.cancel_deadline, D-9 G7). 모르면 생략 */
  cancelDeadline?: string;
};

/** 피드를 보는 사람. 로그인 사용자는 성별(온보딩 전이면 null)과 본인 활성 일정(joined/checked_in)을 갖는다. */
export type FeedViewer =
  | { kind: "signedOut" }
  | { kind: "signedIn"; gender: string | null; bookings: Booking[] };

export type CardActionSlot = {
  id: string;
  status: string;
  joined: number;
  max: number;
  womenOnly: boolean;
  startTime: string;
  endTime?: string;
};

export type CardAction =
  | { kind: "join" }
  | { kind: "signIn" }
  | { kind: "swap"; conflict: Booking }
  | { kind: "full" }
  | { kind: "womenOnly" }
  | { kind: "joined"; hosting: boolean };

/** [start, end) 두 구간이 겹치는지(DB의 tstzrange && 와 같다) */
function overlaps(a: { start: number; end: number }, b: { start: number; end: number }) {
  return a.start < b.end && b.start < a.end;
}

export function findConflict(slot: CardActionSlot, bookings: readonly Booking[]): Booking | null {
  if (!slot.endTime) return null;
  const range = { start: Date.parse(slot.startTime), end: Date.parse(slot.endTime) };
  return (
    bookings.find(
      (booking) =>
        booking.slotId !== slot.id &&
        overlaps(range, { start: Date.parse(booking.startTime), end: Date.parse(booking.endTime) }),
    ) ?? null
  );
}

export function cardAction(slot: CardActionSlot, viewer: FeedViewer): CardAction {
  const mine = viewer.kind === "signedIn" ? viewer.bookings.find((b) => b.slotId === slot.id) : undefined;
  if (mine) return { kind: "joined", hosting: mine.role === "host" };
  if (slot.status === "full" || slot.joined >= slot.max) return { kind: "full" };
  if (viewer.kind === "signedOut") return { kind: "signIn" };
  // 온보딩 전(성별 미입력)이면 판단하지 않는다. 서버가 PROFILE_INCOMPLETE로 온보딩을 연다
  if (slot.womenOnly && viewer.gender !== null && viewer.gender !== "female") return { kind: "womenOnly" };
  const conflict = findConflict(slot, viewer.bookings);
  if (conflict) return { kind: "swap", conflict };
  return { kind: "join" };
}

/** 누를 수 없는 상태(사유 한 줄을 함께 보인다) */
export function isDisabledAction(action: CardAction): boolean {
  return action.kind === "full" || action.kind === "womenOnly" || action.kind === "joined";
}
