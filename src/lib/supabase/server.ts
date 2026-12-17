import "server-only";
// 서버 컴포넌트, Server Action, Route Handler용 클라이언트. 요청마다 새로 만든다.
// 사용자 세션(쿠키)으로 동작하므로 RLS가 적용된다. service role이 필요하면 admin.ts를 쓴다.
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv } from "./env";

export async function createClient(): Promise<SupabaseClient<Database>> {
  const { url, anonKey } = getPublicSupabaseEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // 서버 컴포넌트에서는 쿠키를 쓸 수 없다. 세션 갱신은 proxy(lib/supabase/proxy-session.ts)가 맡는다.
        }
      },
    },
  });
}
