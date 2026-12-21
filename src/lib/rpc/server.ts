import "server-only";
// 서버 전용 RPC 래퍼. service role 클라이언트(lib/supabase/admin)로만 호출하고,
// 호출 전에 권한 검증(QR 서명, 직원 PIN, 운영자 권한 등)을 마쳐야 한다.
import { callRpc, type Db, type RpcArgs } from "./call";
import { auditLogOk, checkedInOk, emptyOk, rateLimitOk, reportStatusOk, slotCancelOk, userSuspensionOk } from "./schemas";

export const performCheckIn = (admin: Db, args: RpcArgs<"perform_check_in">) =>
  callRpc(admin, "perform_check_in", args, checkedInOk);

export const redeemBenefit = (admin: Db, args: RpcArgs<"redeem_benefit">) =>
  callRpc(admin, "redeem_benefit", args, emptyOk);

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
