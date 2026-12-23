import "server-only";

import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { errorDetails } from "@/lib/rpc/schemas";
import { joinSlot } from "@/lib/rpc/user";
import type { Booking } from "./card-action";
import { log } from "@/lib/log";

/**
 * 참여 흐름(04 S2 "첫 참여 안전 안내", 02 2.3). 낙관적 UI 없이 RPC 결과로만 화면을 바꾼다.
 * - 첫 참여(본인 participants 행이 하나도 없음)이고 안내를 아직 확인하지 않았으면 RPC를 부르지 않고 needsSafety
 * - TIME_CONFLICT면 겹치는 내 모임(제목·시간)을 함께 돌려준다(교체 대화상자용, 참가자라 읽을 수 있다)
 * - swap=true는 교체 대화상자의 "Swap and join"(01 BR-04). 기존 일정 취소와 합류는 join_slot이 한 블록에서 처리하고,
 *   실패(MULTIPLE_CONFLICTS·HOST_CANNOT_SWAP·ALREADY_CHECKED_IN_ELSEWHERE·SLOT_FULL 등)면 기존 일정은 그대로다
 * - shareSocial은 상세의 공개 토글(참여 전, JT-211). 기본은 비공개
 * - PROFILE_INCOMPLETE는 온보딩, AUTH_REQUIRED는 로그인으로 보낸다. 온보딩을 이미 마친 사용자의 PROFILE_INCOMPLETE는
 *   정지(JT-803)라서 온보딩 시트 대신 restricted(일반 안내, 사유 비노출)
 * 첫 참여 판단은 안내 표시용일 뿐 권한과 무관하다. 규칙 검사는 join_slot이 한다.
 */
export type JoinFlowResult =
  | { kind: "needsSafety"; cancelDeadline: string; group: string }
  | { kind: "joined"; group: string; swapped: boolean }
  | { kind: "conflict"; group: string; booking: Booking | null }
  | { kind: "profileIncomplete" }
  /** 바뀐 약관에 다시 동의해야 한다(TERMS_UPDATED) */
  | { kind: "consent" }
  | { kind: "restricted" }
  | { kind: "signedOut" }
  | { kind: "failed"; message: RpcErrorMessage };

const DEFAULT_GROUP = "dining";

export async function runJoinFlow(
  db: Db,
  {
    slotId,
    locale,
    safetyConfirmed,
    swap = false,
    shareSocial = false,
  }: { slotId: string; locale: Locale; safetyConfirmed: boolean; swap?: boolean; shareSocial?: boolean },
): Promise<JoinFlowResult> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "signedOut" };

  const slotRes = await db
    .from("slots")
    .select("cancel_deadline, activity_categories(group_code)")
    .eq("id", slotId)
    .maybeSingle();
  if (slotRes.error)
    log.error("join", "slot lookup failed", { code: slotRes.error.code });
  const group = slotRes.data?.activity_categories?.group_code ?? DEFAULT_GROUP;

  // 교체는 겹치는 참가가 있다는 뜻이라 첫 참여가 아니다
  if (!safetyConfirmed && !swap && slotRes.data) {
    const { count, error } = await db
      .from("participants")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    if (error) log.error("join", "history lookup failed", { code: error.code });
    // 조회에 실패하면 안내를 보여 주는 쪽으로(안전 안내를 건너뛰지 않는다)
    if (error || count === 0) {
      return {
        kind: "needsSafety",
        cancelDeadline: slotRes.data.cancel_deadline,
        group,
      };
    }
  }

  const outcome = await joinSlot(db, {
    p_slot_id: slotId,
    p_swap: swap,
    p_share_social: shareSocial,
  });
  if (outcome.ok) return { kind: "joined", group, swapped: outcome.data.swapped };
  if (outcome.kind === "business") {
    switch (outcome.code) {
      case "TIME_CONFLICT":
        return {
          kind: "conflict",
          group,
          booking: await conflictBooking(db, outcome.details),
        };
      case "PROFILE_INCOMPLETE":
        return (await isOnboarded(db, userId)) ? { kind: "restricted" } : { kind: "profileIncomplete" };
      case "AUTH_REQUIRED":
        return { kind: "signedOut" };
      case "TERMS_UPDATED":
        return { kind: "consent" };
    }
  }
  return { kind: "failed", message: rpcErrorMessage(outcome, locale) };
}

/** 본인 행의 온보딩 여부. 조회에 실패하면 온보딩 쪽으로(기존 동작) */
async function isOnboarded(db: Db, userId: string): Promise<boolean> {
  const { data, error } = await db.from("users").select("is_onboarded").eq("id", userId).maybeSingle();
  if (error) log.error("join", "profile lookup failed", { code: error.code });
  return data?.is_onboarded === true;
}

async function conflictBooking(
  db: Db,
  details: Record<string, unknown>,
): Promise<Booking | null> {
  const parsed = errorDetails.TIME_CONFLICT.safeParse(details);
  const conflictId = parsed.success ? parsed.data.conflict_slot_id : undefined;
  if (!conflictId) return null;
  const { data, error } = await db
    .from("slots")
    .select("id, title, start_time, end_time, host_id, cancel_deadline")
    .eq("id", conflictId)
    .maybeSingle();
  if (error) log.error("join", "conflict lookup failed", { code: error.code });
  if (!data) return null;
  const { data: claims } = await db.auth.getClaims();
  return {
    slotId: data.id,
    title: data.title,
    startTime: data.start_time,
    endTime: data.end_time,
    role: data.host_id === claims?.claims.sub ? "host" : "guest",
    cancelDeadline: data.cancel_deadline,
  };
}
