import { createServerClient } from "@supabase/ssr";
import type { BrowserContext } from "@playwright/test";

import { adminClient } from "./supabase";
import { totp } from "./totp";

// 운영자 픽스처(JT-801~): operators 행을 넣고, 인증 앱 등록·검증까지 마친 aal2 세션 쿠키를 브라우저에 넣는다.
// 2단계 인증 화면 자체는 e2e/admin.spec.ts가 검사한다. 여기서는 감사 로그(session.mfa_verified)가 남지 않는다.
/** 사용자별 TOTP 비밀(같은 테스트 프로세스 안에서 다시 로그인할 때 쓴다) */
const secrets = new Map<string, string>();

export async function grantOperator(userId: string) {
  await adminClient().from("operators").upsert({ user_id: userId, note: "e2e", revoked_at: null }).throwOnError();
}

export async function signInOperatorContext(context: BrowserContext, baseURL: string, user: { email: string; password: string }) {
  const jar = new Map<string, string>();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const signIn = await supabase.auth.signInWithPassword(user);
  if (signIn.error) throw signIn.error;

  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) throw factors.error;
  let factorId = factors.data.totp[0]?.id;
  let secret: string | undefined;
  if (!factorId) {
    const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (enrolled.error) throw enrolled.error;
    factorId = enrolled.data.id;
    secret = enrolled.data.totp.secret;
    secrets.set(user.email, secret);
  } else {
    secret = secrets.get(user.email);
  }
  if (!secret) throw new Error("operator TOTP secret is unknown for this user (enroll in the same test file)");
  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId, code: totp(secret) });
  if (verified.error) throw verified.error;
  await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: baseURL })));
}

