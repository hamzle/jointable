"use client";

import * as React from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseAuthCookie } from "@/lib/supabase/env";

/**
 * 화면 표시용 로그인 여부(탭 이동 전 로그인 시트를 띄울지 정하는 용도).
 * 세션 쿠키를 읽기만 하고 서버에 묻지 않는다. 권한 판단은 서버(RPC·RLS)가 한다.
 */
export type AuthStatus = "loading" | "signedIn" | "signedOut";

export function useAuthStatus(): AuthStatus {
  const [status, setStatus] = React.useState<AuthStatus>("loading");

  React.useEffect(() => {
    let supabase: ReturnType<typeof createClient>;
    try {
      supabase = createClient();
    } catch {
      // Supabase 환경변수가 없는 환경(일부 테스트)에서는 비로그인으로 본다
      queueMicrotask(() => setStatus("signedOut"));
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setStatus(data.session ? "signedIn" : "signedOut");
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setStatus(session ? "signedIn" : "signedOut");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return status;
}

/** 세션 쿠키가 아예 없으면 확인을 기다릴 필요 없이 비로그인이다(브라우저 전용). */
export function hasSessionCookie(): boolean {
  return document.cookie.split("; ").some((pair) => isSupabaseAuthCookie(pair.split("=")[0] ?? ""));
}
