"use server";

import { getLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { INTENT_COOKIE } from "@/lib/intent";
import type { Locale } from "@/lib/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { resumeIntent, type ResumeResult } from "./resume";

/** 로그인(OTP 확인 또는 OAuth 콜백) 직후, 그리고 온보딩 완료 후(JT-103) 부른다. */
export async function resumeIntentAction(): Promise<ResumeResult> {
  const cookieStore = await cookies();
  const supabase = await createClient();
  const locale = (await getLocale()) as Locale;
  return resumeIntent(supabase, cookieStore.get(INTENT_COOKIE)?.value, locale, () => {
    cookieStore.delete(INTENT_COOKIE);
  });
}
