import "server-only";
// service role 클라이언트: RLS를 우회한다. 이 파일에서만 만든다(CLAUDE.md 9절).
// 서버 전용 RPC(perform_check_in, redeem_benefit, mark_social_verified, resolve_venue_request 등)와
// 비밀 테이블(venue_secrets) 접근에만 쓰고, 권한 검증을 마친 뒤에 호출한다.
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv } from "./env";

export function createAdminClient(): SupabaseClient<Database> {
  const { url } = getPublicSupabaseEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set on the server (see .env.example)");
  }
  return createClient<Database>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
