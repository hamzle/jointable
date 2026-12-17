// 브라우저에 노출해도 되는 값만 다룬다. 서버 전용 키는 admin.ts에서만 읽는다.
// NEXT_PUBLIC_ 값은 빌드 때 코드에 박히므로 process.env.이름 형태로 직접 읽어야 한다.
export function getPublicSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set (see .env.example)",
    );
  }
  return { url, anonKey };
}

// Supabase 세션 쿠키 이름은 sb-<project-ref>-auth-token(.0, .1 ... 로 나뉠 수 있음)
export function isSupabaseAuthCookie(name: string): boolean {
  return name.startsWith("sb-") && name.includes("-auth-token");
}
