import "server-only";
// 신고 큐(JT-802). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고, 상태 변경은 runOperatorAction → admin_set_report_status.
// reports는 신고자 본인 행만 RLS로 읽을 수 있어, 운영자 화면은 service role로 읽는다.
import { z } from "zod";
import { REPORT_STATUSES } from "@/lib/rpc/schemas";
import { adminSetReportStatus } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";

export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_REASONS = ["harassment", "unsafe", "no_show", "fake_profile", "spam", "sns_misuse", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** 상태별로 바꿀 수 있는 다음 상태(DB admin_set_report_status와 같은 규칙. 최종 판단은 DB) */
export const NEXT_STATUSES: Record<ReportStatus, readonly ReportStatus[]> = {
  new: ["reviewing", "resolved", "dismissed"],
  reviewing: ["resolved", "dismissed"],
  resolved: ["reviewing"],
  dismissed: ["reviewing"],
};

/** 큐 보기: open = new + reviewing(기본) */
export const REPORT_VIEWS = ["open", ...REPORT_STATUSES, "all"] as const;
export type ReportView = (typeof REPORT_VIEWS)[number];

export const QUEUE_LIMIT = 100;
export const NOTE_MAX = 500;

/** 주소 매개변수(?status=&user=). 잘못된 값은 기본값으로 */
export const reportQueueFilter = z.object({
  status: z.enum(REPORT_VIEWS).catch("open"),
  user: z.uuid().optional().catch(undefined),
});
export type ReportQueueFilter = z.infer<typeof reportQueueFilter>;

/** 운영자 화면의 사람. deleted: 탈퇴한 계정(D-19). 이름은 익명(Traveler)이라 화면이 "Deleted"를 함께 보인다 */
export type PersonRef = { id: string; name: string | null; deleted?: boolean };
export type People = Map<string, { name: string; deleted: boolean }>;

/** 불러온 사람 목록에서 PersonRef를 만든다. 없는 사람은 이름 없이 */
export const personRef = (id: string, people: People): PersonRef => {
  const found = people.get(id);
  return { id, name: found?.name ?? null, deleted: found?.deleted ?? false };
};
export type SlotRef = { id: string; title: string; startTime: string; status: string };

export type ReportRow = {
  id: string;
  createdAt: string;
  reason: ReportReason | string;
  detail: string | null;
  status: ReportStatus;
  reporter: PersonRef;
  target: PersonRef | null;
  slot: SlotRef | null;
  handledAt: string | null;
};

export type ReportDetail = ReportRow & {
  handledBy: PersonRef | null;
  note: string | null;
  /** 같은 사람을 대상으로 한 다른 신고 수(이 신고 제외) */
  otherReportsAboutTarget: number;
};

export class ReportLoadError extends Error {
  constructor(
    readonly step: "reports" | "users" | "slots" | "counts",
    readonly code: string,
  ) {
    super(`report ${step} failed`);
    this.name = "ReportLoadError";
  }
}

type Admin = ReturnType<typeof createAdminClient>;
type RawReport = {
  id: string;
  created_at: string;
  reason: string;
  detail: string | null;
  status: string;
  reporter_id: string;
  target_user_id: string | null;
  slot_id: string | null;
  handled_at: string | null;
};

const ROW_COLUMNS = "id, created_at, reason, detail, status, reporter_id, target_user_id, slot_id, handled_at";

function asStatus(value: string): ReportStatus {
  return (REPORT_STATUSES as readonly string[]).includes(value) ? (value as ReportStatus) : "new";
}

async function names(admin: Admin, ids: (string | null | undefined)[]): Promise<People> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const out: People = new Map();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("users").select("id, display_name, deleted_at").in("id", unique);
  if (error) throw new ReportLoadError("users", error.code || "unknown");
  for (const row of data) out.set(row.id, { name: row.display_name, deleted: row.deleted_at !== null });
  return out;
}

async function slots(admin: Admin, ids: (string | null)[]): Promise<Map<string, SlotRef>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const out = new Map<string, SlotRef>();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("slots").select("id, title, start_time, status").in("id", unique);
  if (error) throw new ReportLoadError("slots", error.code || "unknown");
  for (const row of data) out.set(row.id, { id: row.id, title: row.title, startTime: row.start_time, status: row.status });
  return out;
}

function toRow(raw: RawReport, people: People, slotMap: Map<string, SlotRef>): ReportRow {
  return {
    id: raw.id,
    createdAt: raw.created_at,
    reason: raw.reason,
    detail: raw.detail,
    status: asStatus(raw.status),
    reporter: personRef(raw.reporter_id, people),
    target: raw.target_user_id ? personRef(raw.target_user_id, people) : null,
    slot: raw.slot_id ? (slotMap.get(raw.slot_id) ?? null) : null,
    handledAt: raw.handled_at,
  };
}

export type ReportQueue = { rows: ReportRow[]; counts: Record<ReportStatus, number>; user: PersonRef | null };

/** 큐: 처리할 것(open·new·reviewing)은 오래된 순, 끝난 것·전체는 최신 순. 최대 100건 */
export async function loadReportQueue(filter: ReportQueueFilter): Promise<ReportQueue> {
  const admin = createAdminClient();
  let query = admin.from("reports").select(ROW_COLUMNS);
  if (filter.status === "open") query = query.in("status", ["new", "reviewing"]);
  else if (filter.status !== "all") query = query.eq("status", filter.status);
  // user는 zod로 UUID만 통과한다(필터 문자열에 다른 값이 섞이지 않는다)
  if (filter.user) query = query.or(`reporter_id.eq.${filter.user},target_user_id.eq.${filter.user}`);
  const oldestFirst = filter.status === "open" || filter.status === "new" || filter.status === "reviewing";
  const { data, error } = await query
    .order("created_at", { ascending: oldestFirst })
    .order("id", { ascending: true })
    .limit(QUEUE_LIMIT);
  if (error) throw new ReportLoadError("reports", error.code || "unknown");

  const counts = await statusCounts(admin, filter.user);
  const people = await names(admin, [...data.flatMap((r) => [r.reporter_id, r.target_user_id]), filter.user]);
  const slotMap = await slots(admin, data.map((r) => r.slot_id));
  return {
    rows: data.map((raw) => toRow(raw, people, slotMap)),
    counts,
    user: filter.user ? personRef(filter.user, people) : null,
  };
}

async function statusCounts(admin: Admin, user: string | undefined): Promise<Record<ReportStatus, number>> {
  const entries = await Promise.all(
    REPORT_STATUSES.map(async (status) => {
      let query = admin.from("reports").select("id", { count: "exact", head: true }).eq("status", status);
      if (user) query = query.or(`reporter_id.eq.${user},target_user_id.eq.${user}`);
      const { count, error } = await query;
      if (error) throw new ReportLoadError("counts", error.code || "unknown");
      return [status, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<ReportStatus, number>;
}

/** 신고 한 건. 없으면 null */
export async function loadReport(id: string): Promise<ReportDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("reports")
    .select(`${ROW_COLUMNS}, handled_by, resolution_note`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new ReportLoadError("reports", error.code || "unknown");
  if (!data) return null;

  let otherReportsAboutTarget = 0;
  if (data.target_user_id) {
    const { count, error: countError } = await admin
      .from("reports")
      .select("id", { count: "exact", head: true })
      .eq("target_user_id", data.target_user_id)
      .neq("id", data.id);
    if (countError) throw new ReportLoadError("counts", countError.code || "unknown");
    otherReportsAboutTarget = count ?? 0;
  }

  const people = await names(admin, [data.reporter_id, data.target_user_id, data.handled_by]);
  const slotMap = await slots(admin, [data.slot_id]);
  return {
    ...toRow(data, people, slotMap),
    handledBy: data.handled_by ? personRef(data.handled_by, people) : null,
    note: data.resolution_note,
    otherReportsAboutTarget,
  };
}

export const setReportStatusInput = z.object({
  reportId: z.uuid(),
  expected: z.enum(REPORT_STATUSES),
  status: z.enum(["reviewing", "resolved", "dismissed"]),
  note: z.string().max(NOTE_MAX),
});

/**
 * 상태 변경(운영자 Action). 메모는 화면의 현재 값을 그대로 보낸다(빈 값이면 지운다).
 * 감사 로그: report.set_status, 대상 report, detail { from, to, has_note } — 메모 내용은 넣지 않는다
 */
export async function setReportStatus(input: unknown): Promise<OperatorActionResult<{ status: ReportStatus }>> {
  const parsed = setReportStatusInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { reportId, expected, status, note } = parsed.data;
  const trimmed = note.trim();

  return runOperatorAction(
    { action: "report.set_status", targetType: "report", targetId: reportId, detail: { from: expected, to: status, has_note: trimmed.length > 0 } },
    async ({ operatorId, admin }) => {
      const outcome = await adminSetReportStatus(admin, {
        p_report_id: reportId,
        p_operator: operatorId,
        p_expected: expected,
        p_status: status,
        p_note: trimmed,
      });
      if (outcome.ok) return { ok: true, data: outcome.data };
      return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
    },
  );
}

