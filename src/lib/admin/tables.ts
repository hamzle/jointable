import "server-only";
// 모임 관리와 강제 취소(JT-804). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고, 취소는 runOperatorAction → admin_cancel_slot.
// 사용자 세션으로는 취소·완료된 모임이나 남의 참가 행을 읽을 수 없어 운영자 화면은 service role로 읽는다.
// 화면에 필요한 칸만 고른다(참가자는 표시 이름만, 이메일·국적 등은 읽지 않는다).
import { z } from "zod";
import { adminCancelSlot } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";
import { personRef, type People, type PersonRef } from "./reports";

export const CANCEL_REASONS = ["venue_unavailable", "safety", "host_request", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export const CANCEL_NOTE_MAX = 500;
export const TABLE_LIST_LIMIT = 100;

/** 강제 취소할 수 있는 상태(DB admin_cancel_slot과 같은 조건. 최종 판단은 DB) */
const ACTIVE_STATUSES = ["open", "confirmed", "full"] as const;
export type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

export type ParticipantStatus = "joined" | "checked_in" | "cancelled" | "no_show";

export type AdminTableRow = {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  joined: number;
  min: number;
  max: number;
  host: PersonRef;
};

export type AdminTable = AdminTableRow & {
  checkedIn: number;
  category: { code: string; labelEn: string; labelKo: string } | null;
  venue: { nameEn: string | null; nameKo: string } | null;
  checkinMethod: string;
  womenOnly: boolean;
  roster: { user: PersonRef; role: "host" | "guest"; status: ParticipantStatus }[];
  cancellation: {
    createdAt: string;
    operator: PersonRef;
    reason: CancelReason;
    note: string;
    reportId: string | null;
    previousStatus: ActiveStatus;
    cancelledParticipants: number;
    checkedInKept: number;
  } | null;
  reports: { id: string; createdAt: string; reason: string; status: string }[];
  /** 지금 강제 취소할 수 있는지(종료 전이고 진행 상태) */
  cancellable: boolean;
};

export class TableLoadError extends Error {
  constructor(
    readonly step: "slots" | "names" | "roster" | "cancellation" | "reports" | "meta",
    readonly code: string,
  ) {
    super(`admin table ${step} failed`);
    this.name = "TableLoadError";
  }
}

type Admin = ReturnType<typeof createAdminClient>;

async function names(admin: Admin, ids: string[]): Promise<People> {
  const unique = [...new Set(ids)];
  const out: People = new Map();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("users").select("id, display_name, deleted_at").in("id", unique);
  if (error) throw new TableLoadError("names", error.code || "unknown");
  for (const row of data) out.set(row.id, { name: row.display_name, deleted: row.deleted_at !== null });
  return out;
}

const person = (id: string, people: People): PersonRef => personRef(id, people);

const SLOT_COLUMNS = "id, title, start_time, end_time, status, joined_count, min_participants, max_participants, host_id";

/** 진행 중이거나 예정된 모임(종료 전, open/confirmed/full). 시작이 가까운 순, 최대 100개 */
export async function loadActiveTables(now: Date = new Date()): Promise<AdminTableRow[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("slots")
    .select(SLOT_COLUMNS)
    .in("status", [...ACTIVE_STATUSES])
    .gt("end_time", now.toISOString())
    .order("start_time", { ascending: true })
    .order("id", { ascending: true })
    .limit(TABLE_LIST_LIMIT);
  if (error) throw new TableLoadError("slots", error.code || "unknown");
  const people = await names(
    admin,
    data.map((row) => row.host_id),
  );
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    joined: row.joined_count,
    min: row.min_participants,
    max: row.max_participants,
    host: person(row.host_id, people),
  }));
}

function asParticipantStatus(value: string): ParticipantStatus {
  return value === "checked_in" || value === "cancelled" || value === "no_show" ? value : "joined";
}

function asActive(value: string): ActiveStatus {
  return value === "confirmed" || value === "full" ? value : "open";
}

function asReason(value: string): CancelReason {
  return (CANCEL_REASONS as readonly string[]).includes(value) ? (value as CancelReason) : "other";
}

/** 모임 한 건(운영자 화면). 없거나 id 형식이 틀리면 null */
export async function loadAdminTable(id: string, now: Date = new Date()): Promise<AdminTable | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data: slot, error } = await admin
    .from("slots")
    .select(`${SLOT_COLUMNS}, checked_in_count, category_code, venue_id, checkin_method, women_only`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new TableLoadError("slots", error.code || "unknown");
  if (!slot) return null;

  const [category, venue, roster, cancellation, reports] = await Promise.all([
    admin.from("activity_categories").select("code, label_en, label_ko").eq("code", slot.category_code).maybeSingle(),
    admin.from("venues").select("name_en, name_ko").eq("id", slot.venue_id).maybeSingle(),
    admin.from("participants").select("user_id, role, status, joined_at").eq("slot_id", id).order("joined_at", { ascending: true }),
    admin
      .from("slot_cancellations")
      .select("created_at, operator_id, reason, note, report_id, previous_status, cancelled_participants, checked_in_kept")
      .eq("slot_id", id)
      .maybeSingle(),
    admin.from("reports").select("id, created_at, reason, status").eq("slot_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  if (category.error) throw new TableLoadError("meta", category.error.code || "unknown");
  if (venue.error) throw new TableLoadError("meta", venue.error.code || "unknown");
  if (roster.error) throw new TableLoadError("roster", roster.error.code || "unknown");
  if (cancellation.error) throw new TableLoadError("cancellation", cancellation.error.code || "unknown");
  if (reports.error) throw new TableLoadError("reports", reports.error.code || "unknown");

  const people = await names(admin, [
    slot.host_id,
    ...roster.data.map((row) => row.user_id),
    ...(cancellation.data ? [cancellation.data.operator_id] : []),
  ]);
  const active = (ACTIVE_STATUSES as readonly string[]).includes(slot.status);
  return {
    id: slot.id,
    title: slot.title,
    startTime: slot.start_time,
    endTime: slot.end_time,
    status: slot.status,
    joined: slot.joined_count,
    min: slot.min_participants,
    max: slot.max_participants,
    host: person(slot.host_id, people),
    checkedIn: slot.checked_in_count,
    category: category.data ? { code: category.data.code, labelEn: category.data.label_en, labelKo: category.data.label_ko } : null,
    venue: venue.data ? { nameEn: venue.data.name_en, nameKo: venue.data.name_ko } : null,
    checkinMethod: slot.checkin_method,
    womenOnly: slot.women_only,
    roster: roster.data.map((row) => ({
      user: person(row.user_id, people),
      role: row.role === "host" ? ("host" as const) : ("guest" as const),
      status: asParticipantStatus(row.status),
    })),
    cancellation: cancellation.data
      ? {
          createdAt: cancellation.data.created_at,
          operator: person(cancellation.data.operator_id, people),
          reason: asReason(cancellation.data.reason),
          note: cancellation.data.note,
          reportId: cancellation.data.report_id,
          previousStatus: asActive(cancellation.data.previous_status),
          cancelledParticipants: cancellation.data.cancelled_participants,
          checkedInKept: cancellation.data.checked_in_kept,
        }
      : null,
    reports: reports.data.map((row) => ({ id: row.id, createdAt: row.created_at, reason: row.reason, status: row.status })),
    cancellable: active && new Date(slot.end_time).getTime() > now.getTime(),
  };
}

/** 주소의 ?report= (선택). UUID가 아니면 무시한다. 그 신고의 모임이 맞는지는 DB가 본다 */
export const tableReportParam = z.uuid().optional().catch(undefined);

export const cancelSlotInput = z.object({
  slotId: z.uuid(),
  reason: z.enum(CANCEL_REASONS),
  note: z.string().trim().min(1).max(CANCEL_NOTE_MAX),
  reportId: z.uuid().optional(),
});

export type CancelSlotResult = { cancelledParticipants: number; checkedInKept: number; notified: number };

/**
 * 강제 취소(운영자 Action). 사유 코드와 메모는 필수다. 참가자에게는 사유 없이 slot_cancelled 알림만 간다.
 * 감사 로그: slot.cancel, 대상 slot, detail { reason, has_report } — 메모 내용은 넣지 않는다(slot_cancellations에 있다)
 */
export async function cancelSlot(input: unknown): Promise<OperatorActionResult<CancelSlotResult>> {
  const parsed = cancelSlotInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { slotId, reason, note, reportId } = parsed.data;

  return runOperatorAction(
    { action: "slot.cancel", targetType: "slot", targetId: slotId, detail: { reason, has_report: reportId !== undefined } },
    async ({ operatorId, admin }) => {
      const outcome = await adminCancelSlot(admin, {
        p_slot_id: slotId,
        p_operator: operatorId,
        p_reason: reason,
        p_note: note,
        p_report_id: reportId,
      });
      if (outcome.ok) return { ok: true, data: outcome.data };
      return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
    },
  );
}
