import "server-only";
// 로그인과 무관한 공개 데이터(마스터 데이터)용 서버 클라이언트. 쿠키를 읽지도 쓰지도 않아 "use cache" 안에서 쓸 수 있다.
// anon 키라 RLS가 비로그인 기준으로 적용된다. 사용자별 데이터에는 쓰지 않는다(server.ts를 쓴다).
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv } from "./env";

export function createPublicClient(): SupabaseClient<Database> {
  const { url, anonKey } = getPublicSupabaseEnv();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll: () => [],
      setAll: () => {},
    },
  });
}
