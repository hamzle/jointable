// 사용자 RPC 래퍼. 브라우저(lib/supabase/client)와 서버(lib/supabase/server) 클라이언트 모두 받는다.
// 인자 이름은 SQL 그대로(p_ 접두사). 결과는 RpcOutcome으로, 오류 문구는 messages.ts가 정한다.
import { z } from "zod";

import { callRowsRpc, callRpc, type Db, type RpcArgs } from "./call";
import type { RpcOutcome } from "./result";
import {
  checkedInOk, createSlotOk, emptyOk, issueCheckinCodeOk, joinSlotOk, leaveSlotOk, legalAcceptOk,
  myBlocks, myReviewTargets, requestVenueSlotOk, saveStoreHostOk, slotHostStore, slotSocialLinks, socialVerificationOk,
  submitReviewOk, type MyBlock, type MyReviewTarget, type SlotHostStore, type SlotSocialLink,
} from "./schemas";

export const completeOnboarding = (db: Db, args: RpcArgs<"complete_onboarding">) =>
  callRpc(db, "complete_onboarding", args, emptyOk);

/** 바뀐 약관·처리방침에 다시 동의(온보딩을 마친 사용자) */
export const acceptLegal = (db: Db, args: RpcArgs<"accept_legal">) => callRpc(db, "accept_legal", args, legalAcceptOk);

// 02 2.2: 기본값이 없는 인자도 NULL이면 카테고리 기본값·빈 값을 쓴다. 생성된 타입은 NULL을 받지 않아 여기서만 넓힌다.
type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] | null };
export type CreateSlotArgs = Nullable<RpcArgs<"create_slot">, "p_description" | "p_duration_min" | "p_main_language">;

export const createSlot = (db: Db, args: CreateSlotArgs) =>
  callRpc(db, "create_slot", args as RpcArgs<"create_slot">, createSlotOk);

/** create_free_venue_slot(JT-313): 장소 이름·지역·주소를 직접 입력해 연다. 나머지 인자는 create_slot과 같다 */
export type CreateFreeVenueSlotArgs = Nullable<
  RpcArgs<"create_free_venue_slot">,
  "p_description" | "p_duration_min" | "p_main_language"
>;
export const createFreeVenueSlot = (db: Db, args: CreateFreeVenueSlotArgs) =>
  callRpc(db, "create_free_venue_slot", args as RpcArgs<"create_free_venue_slot">, createSlotOk);

/** get_slot_place_address(JT-313): 직접 입력 장소의 주소. 로그인 사용자만, 볼 수 없으면 null */
export const getSlotPlaceAddress = (db: Db, args: RpcArgs<"get_slot_place_address">): Promise<RpcOutcome<string | null>> =>
  callRowsRpc(db, "get_slot_place_address", args, z.string().nullable());

export const joinSlot = (db: Db, args: RpcArgs<"join_slot">) =>
  callRpc(db, "join_slot", args, joinSlotOk);

export const leaveSlot = (db: Db, args: RpcArgs<"leave_slot">) =>
  callRpc(db, "leave_slot", args, leaveSlotOk);

export const upsertSocialLink = (db: Db, args: RpcArgs<"upsert_social_link">) =>
  callRpc(db, "upsert_social_link", args, emptyOk);

export const removeSocialLink = (db: Db, args: RpcArgs<"remove_social_link">) =>
  callRpc(db, "remove_social_link", args, emptyOk);

/** request_social_verification(JT-502, D-12): 수동 인증 코드 발급(또는 유효한 코드 다시 받기) */
export const requestSocialVerification = (db: Db, args: RpcArgs<"request_social_verification">) =>
  callRpc(db, "request_social_verification", args, socialVerificationOk);

/** submit_social_verification(JT-502): 소개란에 코드를 적었다. 운영자 확인을 기다린다 */
export const submitSocialVerification = (db: Db, args: RpcArgs<"submit_social_verification">) =>
  callRpc(db, "submit_social_verification", args, emptyOk);

/** 점포 호스트 전환·수정(D-21a, JT-312). 주소 검사는 DB(store_url_kind)가 최종 판단한다 */
export const saveStoreHost = (db: Db, args: RpcArgs<"save_store_host">) => callRpc(db, "save_store_host", args, saveStoreHostOk);

export const removeStoreHost = (db: Db) => callRpc(db, "remove_store_host", {}, emptyOk);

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

// 아래 둘은 {ok} 형태가 아니라 행 배열을 반환한다.
export const getSlotSocialLinks = (db: Db, args: RpcArgs<"get_slot_social_links">): Promise<RpcOutcome<SlotSocialLink[]>> =>
  callRowsRpc(db, "get_slot_social_links", args, slotSocialLinks);

/** get_slot_host_store(JT-312): 호스트가 점포 호스트면 점포 이름·주소 한 행 */
export const getSlotHostStore = (db: Db, args: RpcArgs<"get_slot_host_store">): Promise<RpcOutcome<SlotHostStore[]>> =>
  callRowsRpc(db, "get_slot_host_store", args, slotHostStore);

/** list_my_blocks(JT-603): 내가 차단한 사람만, 최근 순 */
export const listMyBlocks = (db: Db): Promise<RpcOutcome<MyBlock[]>> => callRowsRpc(db, "list_my_blocks", {}, myBlocks);

/** submit_review(JT-604): 한 모임의 리뷰를 한 번에. p_reviews는 [{ reviewee_id, rating, tags }] */
export const submitReview = (db: Db, args: RpcArgs<"submit_review">) =>
  callRpc(db, "submit_review", args, submitReviewOk);

/** list_my_review_targets(JT-604): 기한 안에 아직 평가하지 않은 사람 */
export const listMyReviewTargets = (db: Db): Promise<RpcOutcome<MyReviewTarget[]>> =>
  callRowsRpc(db, "list_my_review_targets", {}, myReviewTargets);
