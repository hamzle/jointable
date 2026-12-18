// 사용자 RPC 래퍼. 브라우저(lib/supabase/client)와 서버(lib/supabase/server) 클라이언트 모두 받는다.
// 인자 이름은 SQL 그대로(p_ 접두사). 결과는 RpcOutcome으로, 오류 문구는 messages.ts가 정한다.
import { callRpc, type Db, type RpcArgs } from "./call";
import { parseRpcResult, reportRpcSystemError, SYSTEM_FAILURE, type RpcOutcome } from "./result";
import {
  checkedInOk, createSlotOk, emptyOk, issueCheckinCodeOk, joinSlotOk, leaveSlotOk,
  requestVenueSlotOk, slotSocialLinks, type SlotSocialLink,
} from "./schemas";

export const completeOnboarding = (db: Db, args: RpcArgs<"complete_onboarding">) =>
  callRpc(db, "complete_onboarding", args, emptyOk);

// 02 2.2: 기본값이 없는 인자도 NULL이면 카테고리 기본값·빈 값을 쓴다. 생성된 타입은 NULL을 받지 않아 여기서만 넓힌다.
type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] | null };
export type CreateSlotArgs = Nullable<RpcArgs<"create_slot">, "p_description" | "p_duration_min" | "p_main_language">;

export const createSlot = (db: Db, args: CreateSlotArgs) =>
  callRpc(db, "create_slot", args as RpcArgs<"create_slot">, createSlotOk);

export const joinSlot = (db: Db, args: RpcArgs<"join_slot">) =>
  callRpc(db, "join_slot", args, joinSlotOk);

export const leaveSlot = (db: Db, args: RpcArgs<"leave_slot">) =>
  callRpc(db, "leave_slot", args, leaveSlotOk);

export const upsertSocialLink = (db: Db, args: RpcArgs<"upsert_social_link">) =>
  callRpc(db, "upsert_social_link", args, emptyOk);

export const removeSocialLink = (db: Db, args: RpcArgs<"remove_social_link">) =>
  callRpc(db, "remove_social_link", args, emptyOk);

export const setSocialSharing = (db: Db, args: RpcArgs<"set_social_sharing">) =>
  callRpc(db, "set_social_sharing", args, emptyOk);

export const issueCheckinCode = (db: Db, args: RpcArgs<"issue_checkin_code">) =>
  callRpc(db, "issue_checkin_code", args, issueCheckinCodeOk);

// 무차별 대입 방지 rate limit은 이 호출을 감싸는 서버 코드가 맡는다(JT-405).
export const checkInWithCode = (db: Db, args: RpcArgs<"check_in_with_code">) =>
  callRpc(db, "check_in_with_code", args, checkedInOk);

export const requestVenueSlot = (db: Db, args: RpcArgs<"request_venue_slot">) =>
  callRpc(db, "request_venue_slot", args, requestVenueSlotOk);

export const cancelVenueRequest = (db: Db, args: RpcArgs<"cancel_venue_request">) =>
  callRpc(db, "cancel_venue_request", args, emptyOk);

// get_slot_social_links는 {ok} 형태가 아니라 행 배열을 반환한다.
export async function getSlotSocialLinks(
  db: Db,
  args: RpcArgs<"get_slot_social_links">,
): Promise<RpcOutcome<SlotSocialLink[]>> {
  try {
    const { data, error } = await db.rpc("get_slot_social_links", args);
    if (error) return parseRpcResult("get_slot_social_links", { data, error }, slotSocialLinks);
    const parsed = slotSocialLinks.safeParse(data);
    if (parsed.success) return { ok: true, data: parsed.data };
    reportRpcSystemError("get_slot_social_links", "response did not match the row schema");
  } catch (cause) {
    reportRpcSystemError("get_slot_social_links", cause instanceof Error ? cause.name : "thrown");
  }
  return SYSTEM_FAILURE;
}
