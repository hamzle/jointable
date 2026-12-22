import "server-only";
// 사용자 정지·해제(JT-803). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고, 바꾸기는 runOperatorAction → admin_set_user_suspension.
// users는 본인 행만, user_suspensions는 클라이언트가 전혀 읽을 수 없어 운영자 화면은 service role로 읽는다.
// 화면에 필요한 칸만 고른다(이메일·국적 등 개인정보는 읽지 않는다).
import { z } from "zod";
import { adminSetUserSuspension } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";
import type { PersonRef, SlotRef } from "./reports";

export const SUSPENSION_NOTE_MAX = 500;
export const SUSPENDED_LIST_LIMIT = 100;
export const HISTORY_LIMIT = 20;
export const UPCOMING_LIMIT = 20;

export type SuspensionAction = "suspend" | "unsuspend";

export type SuspensionRecord = {
  id: number;
  action: SuspensionAction;
  createdAt: string;
  operator: PersonRef;
  note: string;
  reportId: string | null;
  leftTables: number;
  cancelledTables: number;
};

export type UpcomingTable = SlotRef & { role: "host" | "guest" };

export type AdminUser = {
  id: string;
  name: string;
  createdAt: string;
  onboarded: boolean;
  suspended: boolean;
  /** 탈퇴 시각(D-19). 있으면 이름·프로필은 익명이고 로그인할 수 없다 */
  deletedAt: string | null;
  reportsAbout: number;
  reportsBy: number;
  /** 정지하면 빠지는 모임: joined이고 아직 시작하지 않은 open/confirmed/full (DB 함수와 같은 조건) */
  upcoming: UpcomingTable[];
  history: SuspensionRecord[];
};

export type SuspendedUserRow = { id: string; name: string; suspendedAt: string | null };

export class UserLoadError extends Error {
  constructor(
    readonly step: "user" | "counts" | "tables" | "history" | "names" | "list",
    readonly code: string,
  ) {
    super(`admin user ${step} failed`);
    this.name = "UserLoadError";
  }
}

type Admin = ReturnType<typeof createAdminClient>;

async function names(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("users").select("id, display_name").in("id", unique);
  if (error) throw new UserLoadError("names", error.code || "unknown");
  for (const row of data) out.set(row.id, row.display_name);
  return out;
}

async function reportCount(admin: Admin, column: "target_user_id" | "reporter_id", id: string): Promise<number> {
  const { count, error } = await admin.from("reports").select("id", { count: "exact", head: true }).eq(column, id);
  if (error) throw new UserLoadError("counts", error.code || "unknown");
  return count ?? 0;
}

async function upcomingTables(admin: Admin, id: string, now: Date): Promise<UpcomingTable[]> {
  const { data, error } = await admin
    .from("participants")
    .select("role, slots!inner(id, title, start_time, status)")
    .eq("user_id", id)
    .eq("status", "joined")
    .in("slots.status", ["open", "confirmed", "full"])
    .gt("slots.start_time", now.toISOString())
    .limit(UPCOMING_LIMIT);
  if (error) throw new UserLoadError("tables", error.code || "unknown");
  return data
    .map((row) => ({
      id: row.slots.id,
      title: row.slots.title,
      startTime: row.slots.start_time,
      status: row.slots.status,
      role: row.role === "host" ? ("host" as const) : ("guest" as const),
    }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

async function history(admin: Admin, id: string): Promise<SuspensionRecord[]> {
  const { data, error } = await admin
    .from("user_suspensions")
    .select("id, action, created_at, operator_id, note, report_id, left_tables, cancelled_tables")
    .eq("user_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw new UserLoadError("history", error.code || "unknown");
  const people = await names(
    admin,
    data.map((row) => row.operator_id),
  );
  return data.map((row) => ({
    id: row.id,
    action: row.action === "unsuspend" ? "unsuspend" : "suspend",
    createdAt: row.created_at,
    operator: { id: row.operator_id, name: people.get(row.operator_id) ?? null },
    note: row.note,
    reportId: row.report_id,
    leftTables: row.left_tables,
    cancelledTables: row.cancelled_tables,
  }));
}

/** 사용자 한 명(운영자 화면). 없거나 id 형식이 틀리면 null */
export async function loadAdminUser(id: string, now: Date = new Date()): Promise<AdminUser | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("users")
    .select("id, display_name, created_at, is_onboarded, is_suspended, deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new UserLoadError("user", error.code || "unknown");
  if (!data) return null;

  const [reportsAbout, reportsBy, upcoming, records] = await Promise.all([
    reportCount(admin, "target_user_id", id),
    reportCount(admin, "reporter_id", id),
    upcomingTables(admin, id, now),
    history(admin, id),
  ]);
  return {
    id: data.id,
    name: data.display_name,
    createdAt: data.created_at,
    onboarded: data.is_onboarded,
    suspended: data.is_suspended,
    deletedAt: data.deleted_at,
    reportsAbout,
    reportsBy,
    upcoming,
    history: records,
  };
}

/** 정지 중인 사용자(최근 정지 순, 최대 100명) */
export async function loadSuspendedUsers(): Promise<SuspendedUserRow[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("users")
    .select("id, display_name")
    .eq("is_suspended", true)
    .limit(SUSPENDED_LIST_LIMIT);
  if (error) throw new UserLoadError("list", error.code || "unknown");
  if (data.length === 0) return [];

  const { data: records, error: recordError } = await admin
    .from("user_suspensions")
    .select("user_id, created_at")
    .eq("action", "suspend")
    .in(
      "user_id",
      data.map((row) => row.id),
    )
    .order("created_at", { ascending: false });
  if (recordError) throw new UserLoadError("history", recordError.code || "unknown");
  const latest = new Map<string, string>();
  for (const record of records) if (!latest.has(record.user_id)) latest.set(record.user_id, record.created_at);

  return data
    .map((row) => ({ id: row.id, name: row.display_name, suspendedAt: latest.get(row.id) ?? null }))
    .sort((a, b) => (b.suspendedAt ?? "").localeCompare(a.suspendedAt ?? ""));
}

/** 주소의 ?report= (선택). UUID가 아니면 무시한다. 대상이 맞는지는 DB가 본다 */
export const reportParam = z.uuid().optional().catch(undefined);

export const setUserSuspensionInput = z.object({
  userId: z.uuid(),
  suspend: z.boolean(),
  note: z.string().trim().min(1).max(SUSPENSION_NOTE_MAX),
  reportId: z.uuid().optional(),
});

export type SuspensionResult = { suspended: boolean; leftTables: number; cancelledTables: number };

/**
 * 정지·해제(운영자 Action). 사유는 필수다.
 * 감사 로그: user.suspend | user.unsuspend, 대상 user, detail { has_report } — 사유 내용은 넣지 않는다(user_suspensions에 있다)
 */
export async function setUserSuspension(input: unknown): Promise<OperatorActionResult<SuspensionResult>> {
  const parsed = setUserSuspensionInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { userId, suspend, note, reportId } = parsed.data;

  return runOperatorAction(
    {
      action: suspend ? "user.suspend" : "user.unsuspend",
      targetType: "user",
      targetId: userId,
      detail: { has_report: reportId !== undefined },
    },
    async ({ operatorId, admin }) => {
      const outcome = await adminSetUserSuspension(admin, {
        p_user_id: userId,
        p_operator: operatorId,
        p_suspend: suspend,
        p_note: note,
        p_report_id: reportId,
      });
      if (outcome.ok) return { ok: true, data: outcome.data };
      return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
    },
  );
}
