// 브라우저용 클라이언트. anon 키와 사용자 세션(쿠키)으로만 동작하므로 RLS가 그대로 적용된다.
// 쓰기는 RPC(lib/rpc)만 쓴다. 테이블 insert/update/delete를 호출하지 않는다.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv } from "./env";

let browserClient: SupabaseClient<Database> | undefined;

export function createClient(): SupabaseClient<Database> {
  if (!browserClient) {
    const { url, anonKey } = getPublicSupabaseEnv();
    browserClient = createBrowserClient<Database>(url, anonKey);
  }
  return browserClient;
}
