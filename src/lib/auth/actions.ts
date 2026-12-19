"use server";

import { getLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { INTENT_COOKIE } from "@/lib/intent";
import type { Locale } from "@/lib/i18n/routing";
import { runSaveLocale } from "@/lib/profile/flow";
import { createClient } from "@/lib/supabase/server";
import { resumeIntent, type ResumeResult } from "./resume";

/** 로그인(OTP 확인 또는 OAuth 콜백) 직후, 그리고 온보딩 완료 후(JT-103) 부른다. */
export async function resumeIntentAction(): Promise<ResumeResult> {
  const cookieStore = await cookies();
  const supabase = await createClient();
  const locale = (await getLocale()) as Locale;
  // 이메일 알림 언어(JT-605). 실패해도 로그인 흐름은 계속한다(없으면 en으로 보낸다)
  await runSaveLocale(supabase, locale);
  return resumeIntent(supabase, cookieStore.get(INTENT_COOKIE)?.value, locale, () => {
    cookieStore.delete(INTENT_COOKIE);
  });
}
