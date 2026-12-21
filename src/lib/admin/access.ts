import "server-only";
// 운영자 화면(/admin) 접근 판정 (JT-801, D-3). proxy와 서버 가드(guard.ts)가 같은 규칙을 쓴다.
//  1) 로그인 → 2) 운영자(operators 행, 회수되지 않음) → 3) 2단계 인증(aal2)
// 운영자가 아니면 2단계 인증 여부와 상관없이 forbidden이다(운영자 화면이 있다는 것 외에는 알려 주지 않는다).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export type AdminAccess = "signed_out" | "forbidden" | "mfa_required" | "ok";

export const ADMIN_PATH = "/admin";
export const ADMIN_MFA_PATH = "/admin/mfa";
/** 운영자가 아닐 때 403으로 보여 주는 화면(주소는 그대로 두고 rewrite한다) */
export const FORBIDDEN_PATH = "/forbidden";

export function isAdminPath(pathname: string): boolean {
  return pathname === ADMIN_PATH || pathname.startsWith(`${ADMIN_PATH}/`);
}

export type SessionUser = { id: string; aal: string | null };

export async function adminAccess(
  supabase: SupabaseClient<Database> | null,
  user: SessionUser | null,
): Promise<AdminAccess> {
  if (!supabase || !user) return "signed_out";
  // 자기 자신의 운영자 여부만 돌려주는 함수(am_i_operator). 오류면 거부한다(기본 거부).
  const { data, error } = await supabase.rpc("am_i_operator");
  if (error || data !== true) return "forbidden";
  return user.aal === "aal2" ? "ok" : "mfa_required";
}
