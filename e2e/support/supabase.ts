import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { BrowserContext } from "@playwright/test";

// 로컬 Supabase(supabase start)에 테스트 사용자를 만들고, 그 세션 쿠키를 브라우저에 넣는다.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for this test (.env.local)`);
  return value;
}

export function adminClient() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function createTestUser() {
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  return { id: data.user.id, email, password };
}

export async function deleteTestUser(id: string) {
  await adminClient().auth.admin.deleteUser(id);
}

/** @supabase/ssr과 같은 형식의 세션 쿠키를 만들어 브라우저 컨텍스트에 넣는다. */
export async function signInContext(context: BrowserContext, baseURL: string, user: { email: string; password: string }) {
  const jar = new Map<string, string>();
  const supabase = createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await supabase.auth.signInWithPassword(user);
  if (error) throw error;
  await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: baseURL })));
}
