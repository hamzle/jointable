import "server-only";
// 감사 로그 조회(JT-801). 운영자 가드(operatorSession)를 통과한 뒤에만 부른다.
// admin_audit_log는 클라이언트 접근이 막혀 있어 service role로 읽는다.
import { createAdminClient } from "@/lib/supabase/admin";

export const AUDIT_PAGE_SIZE = 50;

export type AuditRow = {
  id: number;
  createdAt: string;
  operatorId: string;
  /** 운영자의 표시 이름(운영자 화면에서만 보인다). 없으면 null */
  operatorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  result: string;
};

export class AuditLoadError extends Error {
  constructor(readonly step: "log" | "operators", readonly code: string) {
    super(`audit ${step} failed`);
    this.name = "AuditLoadError";
  }
}

export async function loadRecentAudit(): Promise<AuditRow[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("admin_audit_log")
    .select("id, created_at, operator_id, action, target_type, target_id, result")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(AUDIT_PAGE_SIZE);
  if (error) throw new AuditLoadError("log", error.code || "unknown");

  const operatorIds = [...new Set(data.map((row) => row.operator_id))];
  const names = new Map<string, string>();
  if (operatorIds.length > 0) {
    const users = await admin.from("users").select("id, display_name").in("id", operatorIds);
    if (users.error) throw new AuditLoadError("operators", users.error.code || "unknown");
    for (const user of users.data) names.set(user.id, user.display_name);
  }

  return data.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    operatorId: row.operator_id,
    operatorName: names.get(row.operator_id) ?? null,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    result: row.result,
  }));
}
