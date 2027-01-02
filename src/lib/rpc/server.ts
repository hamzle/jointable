import "server-only";
// 서버 전용 RPC 래퍼. service role 클라이언트(lib/supabase/admin)로만 호출하고,
// 호출 전에 권한 검증(QR 서명, 직원 PIN, 운영자 권한 등)을 마쳐야 한다.
import { callRpc, type Db, type RpcArgs } from "./call";
import {
  accountDeleteOk,
  auditLogOk,
  benefitSaveOk,
  curatedVenueSaveOk,
  checkedInOk,
  emptyOk,
  hotelSaveOk,
  identityDecisionOk,
  rateLimitOk,
  reportStatusOk,
  slotCancelOk,
  storeLinkOk,
  userSuspensionOk,
  venueSaveOk,
  walkTimesReplaceOk,
} from "./schemas";

/** 탈퇴(익명화). 앱 서버가 로그인 세션으로 본인을 확인한 뒤에만 부른다 */
export const deleteAccount = (admin: Db, args: RpcArgs<"delete_account">) =>
  callRpc(admin, "delete_account", args, accountDeleteOk);

export const performCheckIn = (admin: Db, args: RpcArgs<"perform_check_in">) =>
  callRpc(admin, "perform_check_in", args, checkedInOk);

export const redeemBenefit = (admin: Db, args: RpcArgs<"redeem_benefit">) =>
  callRpc(admin, "redeem_benefit", args, emptyOk);

/** SNS OAuth 콜백(JT-503). 제공자에서 읽은 사용자 이름이 저장된 계정 ID와 같을 때만 verified_oauth로 기록한다 */
export const verifySocialOAuth = (admin: Db, args: RpcArgs<"verify_social_oauth">) =>
  callRpc(admin, "verify_social_oauth", args, emptyOk);

/** 본인 인증(JT-504): Veriff 세션을 만든 뒤 시작한 사용자에게 묶는다 */
export const startIdentityVerification = (admin: Db, args: RpcArgs<"start_identity_verification">) =>
  callRpc(admin, "start_identity_verification", args, emptyOk);

/** 본인 인증(JT-504): 서명을 확인한 결정 웹훅의 세션 id와 상태만 넘긴다 */
export const recordIdentityDecision = (admin: Db, args: RpcArgs<"record_identity_decision">) =>
  callRpc(admin, "record_identity_decision", args, identityDecisionOk);

export const markSocialVerified = (admin: Db, args: RpcArgs<"mark_social_verified">) =>
  callRpc(admin, "mark_social_verified", args, emptyOk);

export const resolveVenueRequest = (admin: Db, args: RpcArgs<"resolve_venue_request">) =>
  callRpc(admin, "resolve_venue_request", args, emptyOk);

export const setVenueRequestContacting = (admin: Db, args: RpcArgs<"set_venue_request_contacting">) =>
  callRpc(admin, "set_venue_request_contacting", args, emptyOk);

export const hitRateLimit = (admin: Db, args: RpcArgs<"hit_rate_limit">) =>
  callRpc(admin, "hit_rate_limit", args, rateLimitOk);

export const logAdminAction = (admin: Db, args: RpcArgs<"log_admin_action">) =>
  callRpc(admin, "log_admin_action", args, auditLogOk);

export const adminSetReportStatus = (admin: Db, args: RpcArgs<"admin_set_report_status">) =>
  callRpc(admin, "admin_set_report_status", args, reportStatusOk);

export const adminSetUserSuspension = (admin: Db, args: RpcArgs<"admin_set_user_suspension">) =>
  callRpc(admin, "admin_set_user_suspension", args, userSuspensionOk);

export const adminCancelSlot = (admin: Db, args: RpcArgs<"admin_cancel_slot">) =>
  callRpc(admin, "admin_cancel_slot", args, slotCancelOk);

export const adminSaveVenue = (admin: Db, args: RpcArgs<"admin_save_venue">) =>
  callRpc(admin, "admin_save_venue", args, venueSaveOk);

export const adminRotateVenueQr = (admin: Db, args: RpcArgs<"admin_rotate_venue_qr">) =>
  callRpc(admin, "admin_rotate_venue_qr", args, emptyOk);

export const adminSetStaffPin = (admin: Db, args: RpcArgs<"admin_set_staff_pin">) =>
  callRpc(admin, "admin_set_staff_pin", args, emptyOk);

export const adminSaveBenefit = (admin: Db, args: RpcArgs<"admin_save_benefit">) =>
  callRpc(admin, "admin_save_benefit", args, benefitSaveOk);

export const adminSaveHotel = (admin: Db, args: RpcArgs<"admin_save_hotel">) =>
  callRpc(admin, "admin_save_hotel", args, hotelSaveOk);

export const adminRotateHotelCode = (admin: Db, args: RpcArgs<"admin_rotate_hotel_code">) =>
  callRpc(admin, "admin_rotate_hotel_code", args, emptyOk);

/** admin_link_store / admin_unlink_store(JT-312b, D-21i~k): 점포 계정과 제휴 장소 연결·해제 */
export const adminLinkStore = (admin: Db, args: RpcArgs<"admin_link_store">) => callRpc(admin, "admin_link_store", args, storeLinkOk);

export const adminUnlinkStore = (admin: Db, args: RpcArgs<"admin_unlink_store">) =>
  callRpc(admin, "admin_unlink_store", args, emptyOk);

/** admin_replace_walk_times(JT-808, D-7): 한 숙소의 도보 시간을 목록 내용으로 바꾼다 */
export const adminReplaceWalkTimes = (admin: Db, args: RpcArgs<"admin_replace_walk_times">) =>
  callRpc(admin, "admin_replace_walk_times", args, walkTimesReplaceOk);

export const adminSaveCuratedVenue = (admin: Db, args: RpcArgs<"admin_save_curated_venue">) =>
  callRpc(admin, "admin_save_curated_venue", args, curatedVenueSaveOk);

/** admin_resolve_social_verification(JT-806): 운영자 승인·거절. 운영자 확인은 runOperatorAction이 먼저 한다 */
export const adminResolveSocialVerification = (admin: Db, args: RpcArgs<"admin_resolve_social_verification">) =>
  callRpc(admin, "admin_resolve_social_verification", args, emptyOk);
