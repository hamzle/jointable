// RPC 업무 오류 코드 (docs/02-rpc-contract.md 4절). SQL이 반환하는 코드는 모두 여기 있어야 한다
// (tests/rpc.test.ts가 마이그레이션과 대조한다).
export const RPC_ERROR_CODES = [
  "AUTH_REQUIRED", "PROFILE_INCOMPLETE", "CONSENT_REQUIRED", "ALREADY_ONBOARDED",
  "ADULT_REQUIRED", "CATEGORY_DISABLED", "HOST_VERIFICATION_REQUIRED",
  "VENUE_INVALID", "VENUE_NOT_PARTNER", "VENUE_APPROVAL_REQUIRED", "APPROVAL_OUT_OF_RANGE",
  "WOMEN_ONLY_HOST_REQUIRED", "START_TOO_SOON", "START_TOO_FAR", "END_TOO_LATE", "VENUE_BUSY",
  "TIME_CONFLICT", "MULTIPLE_CONFLICTS", "HOST_CANNOT_SWAP", "ALREADY_CHECKED_IN_ELSEWHERE",
  "WOMEN_ONLY", "NOT_AVAILABLE", "SLOT_NOT_FOUND", "SLOT_CLOSED", "SLOT_FULL", "ALREADY_JOINED",
  "NOT_JOINED", "UNSUPPORTED_PLATFORM", "INVALID_HANDLE", "NO_SOCIAL_LINK", "NOT_JOINED_OR_STARTED",
  "HOST_ONLY", "OUT_OF_WINDOW", "SLOT_NOT_CONFIRMED", "ALREADY_CHECKED_IN", "INVALID_CODE",
  "CHECKIN_METHOD_MISMATCH", "ALREADY_REDEEMED_OR_INVALID", "INVALID_METHOD", "LINK_NOT_FOUND",
  "NON_PARTNER_NOT_ALLOWED", "REQUEST_TOO_SOON", "TOO_MANY_REQUESTS", "INVALID_INPUT",
  "REQUEST_NOT_FOUND", "REQUEST_NOT_CANCELLABLE", "REQUEST_NOT_OPEN",
  "INVALID_DECISION", "INVALID_REASON", "INVALID_WINDOW",
  "RATE_LIMITED", "REVIEW_CLOSED", "ALREADY_REVIEWED",
] as const;

export type RpcErrorCode = (typeof RPC_ERROR_CODES)[number];

// 문구 대신 대화상자·화면 이동으로 처리하는 코드 (docs/04-screens.md 4절)
export const ACTION_CODES = [
  "TIME_CONFLICT", // 합류: 교체 확인 대화상자 / 개설: 시간 재선택
  "HOST_VERIFICATION_REQUIRED", // 호스트 인증 안내 화면
  "VENUE_APPROVAL_REQUIRED", // 장소 요청 화면
] as const satisfies readonly RpcErrorCode[];

// 운영자·서버 전용 코드: 사용자 문구는 JT-801에서 추가한다(06-backlog I-12). 그 전까지는 기본 문구.
export const OPERATOR_CODES = [
  "INVALID_DECISION", "INVALID_REASON", "INVALID_WINDOW", "REQUEST_NOT_OPEN",
  "INVALID_METHOD", "LINK_NOT_FOUND",
] as const satisfies readonly RpcErrorCode[];

export type ActionCode = (typeof ACTION_CODES)[number];
export type OperatorCode = (typeof OPERATOR_CODES)[number];
export type MessageCode = Exclude<RpcErrorCode, ActionCode | OperatorCode>;

const CODE_SET: ReadonlySet<string> = new Set(RPC_ERROR_CODES);
const ACTION_SET: ReadonlySet<string> = new Set(ACTION_CODES);
const OPERATOR_SET: ReadonlySet<string> = new Set(OPERATOR_CODES);

export function isRpcErrorCode(code: string): code is RpcErrorCode {
  return CODE_SET.has(code);
}

export function isActionCode(code: RpcErrorCode): code is ActionCode {
  return ACTION_SET.has(code);
}

export function isOperatorCode(code: RpcErrorCode): code is OperatorCode {
  return OPERATOR_SET.has(code);
}
