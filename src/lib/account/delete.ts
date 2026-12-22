import "server-only";
// 탈퇴(01 BR-14). 순서: 로그인 확인 → delete_account(service role, 익명화와 모임 정리) → Auth soft delete.
// soft delete는 Auth 사용자 행을 남기고 이메일·로그인 수단을 지운다. users 행이 지워지지 않아 기록이 남고,
// 같은 이메일로는 새 계정(새 id)으로 가입된다. Auth 단계가 실패하면 다시 누르면 된다(delete_account는 재호출해도 ok).
// 로그에는 단계와 오류 코드만 남긴다(사용자 ID, 이메일을 남기지 않음).
import { log } from "@/lib/log";
import type { Db } from "@/lib/rpc/call";
import { deleteAccount } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type DeleteAccountResult =
  | { kind: "deleted" }
  | { kind: "failed"; key: "AUTH_REQUIRED" | "ACCOUNT_SUSPENDED" | "DEFAULT" };

export async function runDeleteAccount(db: Db): Promise<DeleteAccountResult> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };

  const admin = createAdminClient();
  const outcome = await deleteAccount(admin, { p_user: userId });
  if (!outcome.ok) {
    if (outcome.kind === "business" && outcome.code === "ACCOUNT_SUSPENDED") return { kind: "failed", key: "ACCOUNT_SUSPENDED" };
    return { kind: "failed", key: "DEFAULT" };
  }

  try {
    const { error } = await admin.auth.admin.deleteUser(userId, true);
    if (error) {
      log.error("account", "auth soft delete failed", { status: error.status ?? null });
      return { kind: "failed", key: "DEFAULT" };
    }
  } catch {
    log.error("account", "auth soft delete threw");
    return { kind: "failed", key: "DEFAULT" };
  }
  log.info("account", "deleted", { count: outcome.data.leftTables, attempt: outcome.data.alreadyDeleted ? 2 : 1 });
  return { kind: "deleted" };
}
