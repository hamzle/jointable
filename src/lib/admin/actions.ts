"use server";
// 운영자 Server Action(JT-801). 운영자 화면의 행동은 runOperatorAction(guard.ts)을 거쳐 권한 확인과 감사 기록을 한다.
// 2단계 인증은 aal2 전이라 runOperatorAction을 쓸 수 없어 mfa.ts가 같은 확인(운영자, 시도 제한, 감사 기록)을 직접 한다.
import type { OperatorActionResult } from "./guard";
import type { HotelInput } from "./hotel-fields";
import { rotateHotelCode, saveHotel, type SaveHotelResult } from "./hotels";
import { verifyMfa, type MfaVerifyResult } from "./mfa";
import { setReportStatus, type ReportStatus } from "./reports";
import { linkStore, unlinkStore } from "./stores";
import { cancelSlot, type CancelReason, type CancelSlotResult } from "./tables";
import { setUserSuspension, type SuspensionResult } from "./users";
import { resolveVerification, type ResolveVerificationInput } from "./social-verifications";
import {
  previewWalkTimes,
  replaceWalkTimes,
  type WalkPreview,
  type WalkSaveResult,
  type WalkTimesInput,
} from "./walk-times";
import type { ApproveRequestInput, CuratedVenueInput, RejectRequestInput } from "./request-fields";
import {
  approveRequest,
  rejectRequest,
  saveCuratedVenue,
  startContacting,
  type SaveCuratedVenueResult,
} from "./venue-requests";
import type { BenefitInput, VenueInput } from "./venue-fields";
import {
  rotateVenueQr,
  saveBenefit,
  saveVenue,
  setStaffPin,
  type SaveBenefitResult,
  type SaveVenueResult,
} from "./venues";

/** 인증 앱 코드를 검증한다. 성공하면 세션 쿠키가 aal2로 바뀌고 감사 로그(session.mfa_verified)가 남는다 */
export async function verifyMfaAction(input: { factorId: string; code: string }): Promise<MfaVerifyResult> {
  return verifyMfa(input);
}

/** 신고 상태 변경(JT-802). 권한 확인·감사 기록은 runOperatorAction이 한다 */
export async function setReportStatusAction(input: {
  reportId: string;
  expected: ReportStatus;
  status: Exclude<ReportStatus, "new">;
  note: string;
}): Promise<OperatorActionResult<{ status: ReportStatus }>> {
  return setReportStatus(input);
}

/** 사용자 정지·해제(JT-803). 정지하면 시작 전 모임에서 빠진다. 권한 확인·감사 기록은 runOperatorAction이 한다 */
export async function setUserSuspensionAction(input: {
  userId: string;
  suspend: boolean;
  note: string;
  reportId?: string;
}): Promise<OperatorActionResult<SuspensionResult>> {
  return setUserSuspension(input);
}

/** 모임 강제 취소(JT-804). 참가자에게 사유 없는 취소 알림이 간다. 권한 확인·감사 기록은 runOperatorAction이 한다 */
export async function cancelSlotAction(input: {
  slotId: string;
  reason: CancelReason;
  note: string;
  reportId?: string;
}): Promise<OperatorActionResult<CancelSlotResult>> {
  return cancelSlot(input);
}

/** 제휴 장소 만들기·고치기(JT-807). 만들 때 QR 서명 키가 함께 생긴다 */
export async function saveVenueAction(input: VenueInput): Promise<OperatorActionResult<SaveVenueResult>> {
  return saveVenue(input);
}

/** QR 서명 키 재발급(JT-807). 이전에 인쇄한 QR은 더 이상 쓸 수 없다 */
export async function rotateVenueQrAction(input: { venueId: string }): Promise<OperatorActionResult<Record<string, never>>> {
  return rotateVenueQr(input);
}

/** 직원 PIN 설정(JT-807). PIN은 서버에서 해시만 저장한다 */
export async function setStaffPinAction(input: { venueId: string; pin: string }): Promise<OperatorActionResult<Record<string, never>>> {
  return setStaffPin(input);
}

/** 혜택 만들기·고치기(JT-807) */
export async function saveBenefitAction(input: BenefitInput): Promise<OperatorActionResult<SaveBenefitResult>> {
  return saveBenefit(input);
}

/** 숙소 만들기·고치기(JT-809). 만들 때 로비 코드가 함께 생긴다 */
export async function saveHotelAction(input: HotelInput): Promise<OperatorActionResult<SaveHotelResult>> {
  return saveHotel(input);
}

/** 로비 코드 재발급(JT-809). 이전에 인쇄한 로비 QR은 더 이상 숙소로 연결되지 않는다 */
export async function rotateHotelCodeAction(input: { hotelId: string }): Promise<OperatorActionResult<Record<string, never>>> {
  return rotateHotelCode(input);
}

/** 점포 계정을 제휴 장소에 연결(JT-312b, D-21i~k). 점포의 자기 장소는 닫힌다 */
export async function linkStoreAction(input: { userId: string; venueId: string }): Promise<OperatorActionResult<{ venueId: string }>> {
  return linkStore(input);
}

/** 점포와 제휴 장소의 연결 해제(JT-312b). 점포의 자기 장소가 다시 열린다 */
export async function unlinkStoreAction(input: { userId: string }): Promise<OperatorActionResult<Record<string, never>>> {
  return unlinkStore(input);
}

/** 장소 요청 처리 시작(JT-805): new → contacting. 처리한 운영자가 기록된다 */
export async function startContactingAction(input: { requestId: string }): Promise<OperatorActionResult<Record<string, never>>> {
  return startContacting(input);
}

/** 장소 요청 승인(JT-805). 점포가 확인해 준 장소·시간대·최대 인원. 사용자에게 알림이 간다 */
export async function approveRequestAction(input: ApproveRequestInput): Promise<OperatorActionResult<Record<string, never>>> {
  return approveRequest(input);
}

/** 장소 요청 거절(JT-805). 사유 코드와 함께 사용자에게 알림이 간다 */
export async function rejectRequestAction(input: RejectRequestInput): Promise<OperatorActionResult<Record<string, never>>> {
  return rejectRequest(input);
}

/** 비제휴 장소 만들기·고치기(JT-805). 운영자가 점포에 확인한 장소만 등록한다 */
export async function saveCuratedVenueAction(input: CuratedVenueInput): Promise<OperatorActionResult<SaveCuratedVenueResult>> {
  return saveCuratedVenue(input);
}

/** SNS 수동 인증 요청 승인·거절(JT-806). 요청자에게 알림이 간다 */
export async function resolveVerificationAction(input: ResolveVerificationInput): Promise<OperatorActionResult<Record<string, never>>> {
  return resolveVerification(input);
}

/** 숙소 도보 시간 CSV 미리 보기(JT-808). 읽기만 하고 감사 기록은 없다 */
export async function previewWalkTimesAction(input: WalkTimesInput): Promise<OperatorActionResult<WalkPreview>> {
  return previewWalkTimes(input);
}

/** 숙소 도보 시간을 CSV 내용으로 바꾼다(JT-808, D-7) */
export async function replaceWalkTimesAction(input: WalkTimesInput): Promise<OperatorActionResult<WalkSaveResult>> {
  return replaceWalkTimes(input);
}
