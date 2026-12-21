import "server-only";
// proxy에서 Supabase 세션을 갱신한다. 갱신된 쿠키는
//  1) 요청 쿠키에 반영해 같은 요청의 서버 컴포넌트가 새 토큰을 보게 하고
//  2) 응답 Set-Cookie와 캐시 금지 헤더로 브라우저에 돌려준다.
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "@/types/database";
import { getPublicSupabaseEnv, isSupabaseAuthCookie } from "./env";

type PendingCookie = { name: string; value: string; options: CookieOptions };

export type SessionUpdate = {
  applyTo(response: NextResponse): NextResponse;
  /** 로그인 세션이 있으면 그 사용자의 클라이언트(RLS 적용). 없으면 null */
  supabase: SupabaseClient<Database> | null;
  /** 검증된 토큰의 사용자 id와 인증 단계(aal1·aal2). 없으면 null */
  user: { id: string; aal: string | null } | null;
};

const NO_UPDATE: SessionUpdate = { applyTo: (response) => response, supabase: null, user: null };

export async function refreshSession(request: NextRequest): Promise<SessionUpdate> {
  // 로그인하지 않은 방문(로비 QR 첫 방문 등)은 Supabase를 부르지 않는다.
  if (!request.cookies.getAll().some(({ name }) => isSupabaseAuthCookie(name))) {
    return NO_UPDATE;
  }

  const { url, anonKey } = getPublicSupabaseEnv();
  const pending: PendingCookie[] = [];
  const pendingHeaders: Record<string, string> = {};

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const cookie of cookiesToSet) {
          request.cookies.set(cookie.name, cookie.value);
          pending.push(cookie);
        }
        Object.assign(pendingHeaders, headers);
      },
    },
  });

  // 토큰을 검증하고 필요하면 갱신한다. 인가는 RPC·RLS가 하고, 결과는 /admin 가드(lib/admin/access.ts)만 쓴다.
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims.sub;
  const aal = data?.claims.aal;

  return {
    supabase,
    user: sub ? { id: sub, aal: typeof aal === "string" ? aal : null } : null,
    applyTo(response) {
      for (const { name, value, options } of pending) {
        response.cookies.set(name, value, options);
      }
      for (const [key, value] of Object.entries(pendingHeaders)) {
        response.headers.set(key, value);
      }
      return response;
    },
  };
}
