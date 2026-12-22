import "server-only";
// SNS 수동 인증 요청 처리(JT-806, D-12). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고,
// 쓰기는 runOperatorAction → admin_resolve_social_verification(service role).
// social_verification_requests는 요청자 본인 행만 RLS로 읽을 수 있어 운영자 화면은 service role로 읽는다.
// D-12: 제출물은 코드뿐이고 운영자가 공개 프로필에서 직접 확인한다. 캡처를 저장하지 않는다. 처리 목표는 제출 후 24시간.
import { z } from "zod";
import { adminResolveSocialVerification } from "@/lib/rpc/server";
import type { RpcOutcome } from "@/lib/rpc/result";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/social/schema";
import { socialLinkTarget } from "@/lib/social/url";
import { createAdminClient } from "@/lib/supabase/admin";
import { VERIFICATION_REJECT_REASONS, type VerificationRejectReason } from "@/lib/trust/status";
import { runOperatorAction, type OperatorActionResult } from "./guard";

/** D-12 처리 목표: 제출 후 이 시간 안에 승인·거절한다 */
export const VERIFICATION_TARGET_HOURS = 24;
export const VERIFICATION_QUEUE_LIMIT = 100;

export const VERIFICATION_VIEWS = ["pending", "approved", "rejected", "all"] as const;
export type VerificationView = (typeof VERIFICATION_VIEWS)[number];
export const verificationQueueFilter = z.object({ status: z.enum(VERIFICATION_VIEWS).catch("pending") });
export type VerificationQueueFilter = z.infer<typeof verificationQueueFilter>;

/** 화면 상태. expired는 저장된 값이 아니라 시각으로 정한다(issued·pending인데 expires_at이 지남) */
export type VerificationStatus = "issued" | "pending" | "approved" | "rejected" | "cancelled" | "expired";

export type VerificationRow = {
  id: string;
  platform: SocialPlatform;
  handle: string;
  code: string;
  status: VerificationStatus;
  submittedAt: string | null;
  expiresAt: string;
  requester: { id: string; name: string | null };
  handledBy: { id: string; name: string | null } | null;
  /** 대기 중인데 제출 후 목표 시간이 지났다 */
  overdue: boolean;
  /** 운영자가 열어 볼 공개 프로필 주소(앱이 플랫폼별로 만든다) */
  profileUrl: string | null;
};

export type VerificationDetail = VerificationRow & {
  rejectReason: VerificationRejectReason | null;
  resolvedAt: string | null;
};

export type VerificationQueue = { rows: VerificationRow[]; counts: Record<VerificationView, number> };
export type VerificationSummary = { pending: number; overdue: number };

export class VerificationLoadError extends Error {
  constructor(
    readonly step: "requests" | "users" | "counts",
    readonly code: string,
  ) {
    super(`social verification ${step} failed`);
    this.name = "VerificationLoadError";
  }
}

type Admin = ReturnType<typeof createAdminClient>;
const COLUMNS = "id, user_id, platform, handle, code, status, submitted_at, expires_at, handled_by, resolved_at, reject_reason";
type RawRow = {
  id: string;
  user_id: string;
  platform: string;
  handle: string;
  code: string;
  status: string;
  submitted_at: string | null;
  expires_at: string;
  handled_by: string | null;
  resolved_at: string | null;
  reject_reason: string | null;
};

const TARGET_MS = VERIFICATION_TARGET_HOURS * 60 * 60 * 1000;
const STORED: readonly string[] = ["issued", "pending", "approved", "rejected", "cancelled"];

export function verificationStatus(status: string, expiresAt: string, now: Date): VerificationStatus {
  const known = (STORED.includes(status) ? status : "cancelled") as Exclude<VerificationStatus, "expired">;
  if ((known === "issued" || known === "pending") && Date.parse(expiresAt) <= now.getTime()) return "expired";
  return known;
}

export function isVerificationOverdue(status: VerificationStatus, submittedAt: string | null, now: Date): boolean {
  return status === "pending" && submittedAt !== null && now.getTime() - Date.parse(submittedAt) > TARGET_MS;
}

function asPlatform(value: string): SocialPlatform {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(value) ? (value as SocialPlatform) : "instagram";
}

async function names(admin: Admin, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("users").select("id, display_name").in("id", unique);
  if (error) throw new VerificationLoadError("users", error.code || "unknown");
  for (const row of data) out.set(row.id, row.display_name);
  return out;
}

function toRow(raw: RawRow, people: Map<string, string>, now: Date): VerificationRow {
  const status = verificationStatus(raw.status, raw.expires_at, now);
  const target = socialLinkTarget(raw.platform, raw.handle);
  return {
    id: raw.id,
    platform: asPlatform(raw.platform),
    handle: raw.handle,
    code: raw.code,
    status,
    submittedAt: raw.submitted_at,
    expiresAt: raw.expires_at,
    requester: { id: raw.user_id, name: people.get(raw.user_id) ?? null },
    handledBy: raw.handled_by ? { id: raw.handled_by, name: people.get(raw.handled_by) ?? null } : null,
    overdue: isVerificationOverdue(status, raw.submitted_at, now),
    profileUrl: target?.kind === "url" ? target.url : null,
  };
}

/** 대기열: 확인할 것(pending, 만료 전)은 제출 순, 나머지는 최근 처리 순. 코드만 받은 요청(issued)은 보이지 않는다 */
export async function loadVerificationQueue(filter: VerificationQueueFilter, now = new Date()): Promise<VerificationQueue> {
  const admin = createAdminClient();
  const nowIso = now.toISOString();
  let query = admin.from("social_verification_requests").select(COLUMNS);
  if (filter.status === "pending") query = query.eq("status", "pending").gt("expires_at", nowIso).order("submitted_at", { ascending: true });
  else if (filter.status === "all") query = query.neq("status", "issued").order("updated_at", { ascending: false });
  else query = query.eq("status", filter.status).order("resolved_at", { ascending: false });
  const { data, error } = await query.order("id", { ascending: true }).limit(VERIFICATION_QUEUE_LIMIT);
  if (error) throw new VerificationLoadError("requests", error.code || "unknown");

  const head = () => admin.from("social_verification_requests").select("id", { count: "exact", head: true });
  const countQueries: Record<VerificationView, PromiseLike<{ count: number | null; error: { code: string } | null }>> = {
    pending: head().eq("status", "pending").gt("expires_at", nowIso),
    approved: head().eq("status", "approved"),
    rejected: head().eq("status", "rejected"),
    all: head().neq("status", "issued"),
  };
  const entries = await Promise.all(
    VERIFICATION_VIEWS.map(async (view) => {
      const { count, error: countError } = await countQueries[view];
      if (countError) throw new VerificationLoadError("counts", countError.code || "unknown");
      return [view, count ?? 0] as const;
    }),
  );
  const people = await names(admin, data.flatMap((r) => [r.user_id, r.handled_by]));
  return { rows: data.map((raw) => toRow(raw, people, now)), counts: Object.fromEntries(entries) as Record<VerificationView, number> };
}

/** 운영자 첫 화면 요약: 확인할 요청, 그중 목표 시간을 넘긴 것 */
export async function loadVerificationSummary(now = new Date()): Promise<VerificationSummary> {
  const admin = createAdminClient();
  const head = () =>
    admin.from("social_verification_requests").select("id", { count: "exact", head: true }).eq("status", "pending").gt("expires_at", now.toISOString());
  const [pending, overdue] = await Promise.all([head(), head().lt("submitted_at", new Date(now.getTime() - TARGET_MS).toISOString())]);
  for (const result of [pending, overdue]) {
    if (result.error) throw new VerificationLoadError("counts", result.error.code || "unknown");
  }
  return { pending: pending.count ?? 0, overdue: overdue.count ?? 0 };
}

/** 요청 한 건. 코드만 받은 요청(issued)은 운영자에게 보이지 않는다(null) */
export async function loadVerification(id: string, now = new Date()): Promise<VerificationDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("social_verification_requests").select(COLUMNS).eq("id", id).neq("status", "issued").maybeSingle();
  if (error) throw new VerificationLoadError("requests", error.code || "unknown");
  if (!data) return null;
  const people = await names(admin, [data.user_id, data.handled_by]);
  const reason = data.reject_reason;
  return {
    ...toRow(data, people, now),
    rejectReason: reason && (VERIFICATION_REJECT_REASONS as readonly string[]).includes(reason) ? (reason as VerificationRejectReason) : null,
    resolvedAt: data.resolved_at,
  };
}

function toActionResult(outcome: RpcOutcome<unknown>): OperatorActionResult<Record<string, never>> {
  if (outcome.ok) return { ok: true, data: {} };
  return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
}

export const resolveVerificationInput = z.discriminatedUnion("decision", [
  z.object({ requestId: z.uuid(), decision: z.literal("approve"), confirmed: z.literal(true) }),
  z.object({ requestId: z.uuid(), decision: z.literal("reject"), reason: z.enum(VERIFICATION_REJECT_REASONS) }),
]);
export type ResolveVerificationInput = z.input<typeof resolveVerificationInput>;

/**
 * 승인(코드를 소개란에서 확인함) 또는 거절(사유 코드). 요청자에게 인앱·이메일 알림이 간다.
 * 감사 로그: social_verification.approve / social_verification.reject, 대상 social_verification, detail { reason }(거절만).
 * 계정 ID·코드는 감사 로그에 넣지 않는다
 */
export async function resolveVerification(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = resolveVerificationInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const v = parsed.data;
  return runOperatorAction(
    {
      action: v.decision === "approve" ? "social_verification.approve" : "social_verification.reject",
      targetType: "social_verification",
      targetId: v.requestId,
      detail: v.decision === "reject" ? { reason: v.reason } : {},
    },
    async ({ operatorId, admin }) =>
      toActionResult(
        await adminResolveSocialVerification(admin, {
          p_request_id: v.requestId,
          p_operator: operatorId,
          p_decision: v.decision,
          ...(v.decision === "reject" ? { p_reject_reason: v.reason } : {}),
        }),
      ),
  );
}
