import { z } from "zod";

/**
 * 신고 입력(04 S8, JT-602). 사유는 reports.reason CHECK 값과 같고, 화면 순서도 이 순서다.
 * 자유 입력은 선택이며 500자까지(DB CHECK reports_detail_length와 같은 한도).
 */
export const REPORT_REASONS = ["harassment", "unsafe", "no_show", "fake_profile", "spam", "sns_misuse", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_DETAIL_MAX = 500;

export const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  detail: z
    .string()
    .trim()
    .max(REPORT_DETAIL_MAX)
    .optional()
    .transform((value) => (value ? value : null)),
  slotId: z.guid().nullable(),
  /** 참가자 행에서 열면 그 사람, ⋯ 메뉴에서 열면 null(모임 신고) */
  targetUserId: z.guid().nullable(),
});
export type ReportInput = z.input<typeof reportSchema>;
