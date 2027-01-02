// RPC별 성공 응답 (docs/02-rpc-contract.md 5절). 알 수 없는 필드는 무시한다.
// uuid는 z.guid()로 검사한다: Postgres uuid 타입은 RFC 변형 비트를 따지지 않는다.
import { z } from "zod";

export const emptyOk = z.looseObject({}).transform(() => ({}));

// record_identity_decision(JT-504): 이 사용자가 지금 신분증 인증을 가졌는지
export const identityDecisionOk = z.looseObject({ verified: z.boolean() });

// accept_legal: 동의한 버전
export const legalAcceptOk = z.looseObject({ version: z.string() });

// admin_set_report_status(JT-802): 바뀐 상태
export const REPORT_STATUSES = ["new", "reviewing", "resolved", "dismissed"] as const;
export const reportStatusOk = z.looseObject({ status: z.enum(REPORT_STATUSES) }).transform(({ status }) => ({ status }));

// admin_set_user_suspension(JT-803): 정지 여부와 정리한 모임 수
export const accountDeleteOk = z
  .looseObject({
    left_tables: z.number().int().min(0),
    cancelled_tables: z.number().int().min(0),
    cancelled_requests: z.number().int().min(0),
    already_deleted: z.boolean(),
  })
  .transform(({ left_tables, cancelled_tables, cancelled_requests, already_deleted }) => ({
    leftTables: left_tables,
    cancelledTables: cancelled_tables,
    cancelledRequests: cancelled_requests,
    alreadyDeleted: already_deleted,
  }));

export const userSuspensionOk = z
  .looseObject({ suspended: z.boolean(), left_tables: z.number().int().min(0), cancelled_tables: z.number().int().min(0) })
  .transform(({ suspended, left_tables, cancelled_tables }) => ({ suspended, leftTables: left_tables, cancelledTables: cancelled_tables }));

// admin_cancel_slot(JT-804): 정리한 인원
export const slotCancelOk = z
  .looseObject({
    cancelled_participants: z.number().int().min(0),
    checked_in_kept: z.number().int().min(0),
    notified: z.number().int().min(0),
  })
  .transform(({ cancelled_participants, checked_in_kept, notified }) => ({
    cancelledParticipants: cancelled_participants,
    checkedInKept: checked_in_kept,
    notified,
  }));

// admin_save_venue(JT-807): 저장한 장소와 끝나지 않은 모임 수(비활성화 안내용)
export const venueSaveOk = z
  .looseObject({ venue_id: z.guid(), created: z.boolean(), upcoming_tables: z.number().int().min(0) })
  .transform(({ venue_id, created, upcoming_tables }) => ({ venueId: venue_id, created, upcomingTables: upcoming_tables }));

// admin_save_benefit(JT-807): 저장한 혜택
export const benefitSaveOk = z
  .looseObject({ benefit_id: z.guid(), created: z.boolean() })
  .transform(({ benefit_id, created }) => ({ benefitId: benefit_id, created }));

// admin_save_hotel(JT-809): 저장한 숙소와 이 숙소를 현재 숙소로 둔 사용자 수(비활성화 안내용)
export const hotelSaveOk = z
  .looseObject({ hotel_id: z.guid(), created: z.boolean(), guests: z.number().int().min(0) })
  .transform(({ hotel_id, created, guests }) => ({ hotelId: hotel_id, created, guests }));

// admin_link_store(JT-312b): 연결한 제휴 장소
export const storeLinkOk = z.looseObject({ venue_id: z.guid() }).transform(({ venue_id }) => ({ venueId: venue_id }));

// request_social_verification(JT-502): 소개란에 적을 코드. 유효한 요청이 있으면 그것을 돌려준다(created=false)
export const socialVerificationOk = z
  .looseObject({
    request_id: z.guid(),
    code: z.string().regex(/^JT-[A-Z0-9]{6}$/),
    status: z.enum(["issued", "pending"]),
    expires_at: z.string(),
    created: z.boolean(),
  })
  .transform(({ request_id, code, status, expires_at, created }) => ({
    requestId: request_id,
    code,
    submitted: status === "pending",
    expiresAt: expires_at,
    created,
  }));

// admin_save_curated_venue(JT-805): 저장한 비제휴 장소
export const curatedVenueSaveOk = z
  .looseObject({ venue_id: z.guid(), created: z.boolean() })
  .transform(({ venue_id, created }) => ({ venueId: venue_id, created }));

// log_admin_action(JT-801): 감사 로그 행 id
/** admin_replace_walk_times(JT-808): 한 숙소의 도보 시간을 바꾼 건수 */
export const walkTimesReplaceOk = z
  .looseObject({ added: z.number().int(), updated: z.number().int(), removed: z.number().int(), unchanged: z.number().int(), total: z.number().int() })
  .transform(({ added, updated, removed, unchanged, total }) => ({ added, updated, removed, unchanged, total }));

export const auditLogOk = z.looseObject({ id: z.number().int() }).transform(({ id }) => ({ id }));

export const createSlotOk = z.object({ slot_id: z.guid() });
export const joinSlotOk = z.object({
  slot_id: z.guid(),
  swapped: z.boolean(),
  /** 교체로 빠진 모임이 취소 마감 뒤라 늦은 취소가 됐는지(D-9 G7) */
  swap_late_cancel: z.boolean().optional(),
});
export const leaveSlotOk = z.object({
  late_cancel: z.boolean().optional(),
  slot_cancelled: z.literal(true).optional(),
});
export const issueCheckinCodeOk = z.object({ code: z.string().regex(/^\d{6}$/), host_checked_in: z.boolean() });
export const checkedInOk = z.object({ checked_in_count: z.number().int().nonnegative() });
export const rateLimitOk = z.object({ allowed: z.boolean(), retry_after_seconds: z.number().int().nonnegative() });
export const requestVenueSlotOk = z.object({ request_id: z.guid() });

export const slotSocialLinks = z.array(
  z.object({
    out_user_id: z.guid(),
    out_role: z.enum(["host", "guest"]),
    out_platform: z.enum(["instagram", "facebook", "x", "threads", "tiktok", "line", "kakaotalk", "wechat"]),
    out_handle: z.string(),
    out_verification: z.enum(["unverified", "verified_oauth", "verified_manual"]),
  }),
);
export type SlotSocialLink = z.infer<typeof slotSocialLinks>[number];

// save_store_host(JT-312): 점포 장소 id
export const saveStoreHostOk = z.looseObject({ venue_id: z.guid() }).transform(({ venue_id }) => ({ venueId: venue_id }));

// get_slot_host_store(JT-312): 호스트의 점포 이름·주소(점포 호스트가 아니면 빈 배열)
export const slotHostStore = z.array(
  z.object({
    out_user_id: z.guid(),
    out_name: z.string(),
    out_url: z.string(),
    out_kind: z.enum(["google_maps", "naver_map", "kakao_map", "website"]),
  }),
);
export type SlotHostStore = z.infer<typeof slotHostStore>[number];

// list_my_blocks(JT-603): 내가 차단한 사람. first name이 없으면 null
export const myBlocks = z.array(
  z.object({
    out_user_id: z.guid(),
    out_first_name: z.string().nullable(),
    out_blocked_at: z.string(),
  }),
);
export type MyBlock = z.infer<typeof myBlocks>[number];

// JT-604 리뷰
export const submitReviewOk = z.object({ count: z.number().int().positive() });
export const myReviewTargets = z.array(
  z.object({
    out_slot_id: z.guid(),
    out_user_id: z.guid(),
    out_first_name: z.string().nullable(),
    out_role: z.enum(["host", "guest"]),
  }),
);
export type MyReviewTarget = z.infer<typeof myReviewTargets>[number];

// 오류 응답의 부가 필드 (docs/02 4절). 문구 변수에 쓴다.
export const errorDetails = {
  START_TOO_SOON: z.object({ min_lead_hours: z.number().positive() }),
  REQUEST_TOO_SOON: z.object({ min_lead_hours: z.number().positive() }),
  START_TOO_FAR: z.object({ max_lead_hours: z.number().positive() }),
  END_TOO_LATE: z.object({ latest_end_local: z.string().regex(/^\d{2}:\d{2}$/) }),
  APPROVAL_OUT_OF_RANGE: z.object({
    party_max: z.number().int().positive(),
    approved_start: z.iso.datetime({ offset: true }).optional(),
    approved_end: z.iso.datetime({ offset: true }).optional(),
  }),
  TIME_CONFLICT: z.object({ conflict_slot_id: z.guid().optional(), conflict_late_cancel: z.boolean().optional() }),
};
