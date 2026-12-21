import "server-only";
// 운영자 화면의 서버 가드(JT-801). proxy가 먼저 막지만, 페이지와 Server Action은 여기서 다시 확인한다.
// Server Action은 어느 주소로도 직접 호출할 수 있으므로(Next-Action 헤더) proxy만 믿지 않는다.
import { log } from "@/lib/log";
import { logAdminAction } from "@/lib/rpc/server";
import type { RpcErrorCode } from "@/lib/rpc/codes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import { adminAccess, type AdminAccess } from "./access";

export type OperatorSession = { access: Exclude<AdminAccess, "ok"> } | { access: "ok"; operatorId: string };

/** 현재 요청의 세션으로 운영자 화면 접근을 판정한다 */
export async function operatorSession(): Promise<OperatorSession> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims.sub;
  const aal = data?.claims.aal;
  const user = sub ? { id: sub, aal: typeof aal === "string" ? aal : null } : null;
  const access = await adminAccess(supabase, user);
  return access === "ok" && user ? { access, operatorId: user.id } : { access: access === "ok" ? "forbidden" : access };
}

/** 운영자 Action 결과. FORBIDDEN은 운영자가 아니거나 2단계 인증 전이다(HTTP 403에 해당) */
export type OperatorActionCode = "FORBIDDEN" | "SYSTEM" | RpcErrorCode;
export type OperatorActionResult<T> = { ok: true; data: T } | { ok: false; code: OperatorActionCode };

export type AuditEntry = {
  /** 행동 코드: <대상>.<동사> (예: session.mfa_verified, report.resolve) */
  action: string;
  targetType?: string;
  /** 대상 id(UUID 등). 이메일·이름 같은 개인정보를 넣지 않는다 */
  targetId?: string;
  /** 분류 값만(결정, 사유 코드 등). 자유 입력 문구·개인정보를 넣지 않는다 */
  detail?: Record<string, Json>;
};

type OperatorContext = { operatorId: string; admin: ReturnType<typeof createAdminClient> };

/**
 * 운영자 Action의 공통 틀: 권한 확인 → 실행 → 감사 로그.
 * 실행 결과가 실패여도(업무 오류 코드) 감사 로그에 남긴다. 권한이 없으면 실행하지 않고 기록도 하지 않는다
 * (운영자 id가 없으므로 감사 로그 대신 서버 로그에 남긴다).
 */
export async function runOperatorAction<T>(
  entry: AuditEntry,
  run: (ctx: OperatorContext) => Promise<OperatorActionResult<T>>,
  /** 성공했을 때만 아는 값(새로 만든 대상의 id 등)으로 감사 항목을 보탠다 */
  auditOnSuccess?: (data: T) => Pick<AuditEntry, "targetId" | "detail">,
): Promise<OperatorActionResult<T>> {
  const session = await operatorSession();
  if (session.access !== "ok") {
    log.warn("admin", "action forbidden", { action: entry.action, reason: session.access });
    return { ok: false, code: "FORBIDDEN" };
  }

  const admin = createAdminClient();
  let result: OperatorActionResult<T>;
  try {
    result = await run({ operatorId: session.operatorId, admin });
  } catch (error) {
    log.error("admin", "action threw", { action: entry.action, name: error instanceof Error ? error.name : "unknown" });
    result = { ok: false, code: "SYSTEM" };
  }

  const extra = result.ok && auditOnSuccess ? auditOnSuccess(result.data) : {};
  const audit = await logAdminAction(admin, {
    p_operator: session.operatorId,
    p_action: entry.action,
    p_result: result.ok ? "ok" : result.code,
    p_target_type: entry.targetType,
    p_target_id: extra.targetId ?? entry.targetId,
    p_detail: { ...entry.detail, ...extra.detail },
  });
  if (!audit.ok) {
    // 행동은 이미 끝났다. 감사 기록 실패는 서버 로그로 남겨 운영 경보로 잡는다(docs/08-logging.md)
    log.error("admin", "audit write failed", {
      action: entry.action,
      code: audit.kind === "system" ? "system" : audit.code,
    });
  }
  return result;
}
