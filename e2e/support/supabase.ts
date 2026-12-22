import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { BrowserContext } from "@playwright/test";

import { LEGAL_VERSION } from "../../src/lib/legal/version";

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

/** 테스트 픽스처: 온보딩을 마친 성인 사용자로 만든다(complete_onboarding 대신 service role로 바로 쓴다). */
export async function markOnboarded(id: string) {
  const now = new Date().toISOString();
  await adminClient()
    .from("users")
    .update({
      nationality: "US",
      age_group: "30s",
      gender: "female",
      languages: ["en"],
      adult_confirmed_at: now,
      terms_accepted_at: now,
      privacy_accepted_at: now,
      // 현재 약관 버전(DB legal_version()과 같은 값)
      legal_version: LEGAL_VERSION,
      is_onboarded: true,
    })
    .eq("id", id)
    .throwOnError();
}

export const PARTNER_VENUE_ID = "00000000-0000-4000-8000-000000000201";

/**
 * 테스트 픽스처: 내일 열리는 제휴 다이닝 슬롯을 만든다. 호스트와 참가자 행을 함께 넣는다.
 * 정원(max)을 참가자 수와 같게 하면 "마감" 슬롯이 된다.
 */
export async function createSlotFixture({
  hostId,
  guestIds = [],
  max,
  hoursFromNow = 26,
  start: fixedStart,
  title = "E2E table",
  min = 2,
  venueId = PARTNER_VENUE_ID,
  venueSource = "partner",
  status,
  joinedCount,
  womenOnly,
  checkinMethod = "venue_qr",
  confirmDeadline,
}: {
  hostId: string;
  guestIds?: string[];
  max: number;
  hoursFromNow?: number;
  /** 정확한 시작 시각(주면 hoursFromNow는 무시) */
  start?: Date;
  title?: string;
  min?: number;
  venueId?: string;
  venueSource?: "partner" | "curated";
  /** 피드 표시용: 서버가 갱신하는 값을 픽스처에서 직접 정한다 */
  status?: "open" | "confirmed" | "full" | "cancelled";
  joinedCount?: number;
  womenOnly?: boolean;
  checkinMethod?: "venue_qr" | "host_code";
  /**
   * 기본은 시작 1시간 전. jt-slot-maintenance 크론(5분)은 이 시각이 지난 open 모임을 취소하므로,
   * 곧 시작하는 open 모임을 테스트 동안 유지하려면 더 늦은 값을 준다
   */
  confirmDeadline?: Date;
}): Promise<string> {
  const admin = adminClient();
  const start = fixedStart ?? new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  if (!fixedStart) start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 90 * 60 * 1000);
  const { data } = await admin
    .from("slots")
    .insert({
      host_id: hostId,
      category_code: "dining_meal",
      venue_id: venueId,
      title,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      min_participants: min,
      max_participants: max,
      ...(status ? { status } : {}),
      ...(joinedCount !== undefined ? { joined_count: joinedCount } : {}),
      ...(womenOnly ? { women_only: true } : {}),
      cancel_deadline: new Date(start.getTime() - 2 * 60 * 60 * 1000).toISOString(),
      checkin_method: checkinMethod,
      confirm_deadline: (confirmDeadline ?? new Date(start.getTime() - 60 * 60 * 1000)).toISOString(),
      venue_source: venueSource,
    })
    .select("id")
    .single()
    .throwOnError();
  const during = `[${start.toISOString()},${end.toISOString()})`;
  await admin
    .from("participants")
    .insert([
      { slot_id: data.id, user_id: hostId, role: "host", during },
      ...guestIds.map((user_id) => ({ slot_id: data.id, user_id, role: "guest", during })),
    ])
    .throwOnError();
  return data.id as string;
}

export async function deleteSlotFixture(id: string) {
  await adminClient().from("slots").delete().eq("id", id);
}

export async function participantRows(slotId: string, userId: string) {
  const { data } = await adminClient()
    .from("participants")
    .select("status")
    .eq("slot_id", slotId)
    .eq("user_id", userId)
    .throwOnError();
  return data;
}

/** 로컬 메일(Mailpit)에서 가장 최근 로그인 코드를 읽는다. */
export async function latestOtp(email: string, after: number): Promise<string> {
  const mailpit = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324";
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const { messages } = (await response.json()) as { messages: { ID: string; Created: string; Snippet: string }[] };
    const fresh = messages.find((m) => Date.parse(m.Created) >= after - 1000);
    const code = fresh?.Snippet.match(/\b(\d{6,10})\b/)?.[1];
    if (code) return code;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("no sign-in code arrived");
}

/** 테스트 사용자로 로그인한 supabase-js 클라이언트(다른 브라우저의 사용자가 RPC를 부르는 상황). */
export async function userClient(user: { email: string; password: string }) {
  const client = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword(user);
  if (error) throw error;
  return client;
}
