"use server";

import { createClient } from "@/lib/supabase/server";
import { runSaveLocale, runSetEmailAlerts, type ProfileResult } from "./flow";

/** 앱 언어 저장(이메일 알림 언어, JT-605). 로그인하지 않았으면 아무것도 하지 않는다 */
export async function saveLocaleAction(locale: unknown): Promise<ProfileResult> {
  return runSaveLocale(await createClient(), locale);
}

/** Me 화면의 이메일 알림 토글(JT-605) */
export async function setEmailAlertsAction(enabled: unknown): Promise<ProfileResult> {
  return runSetEmailAlerts(await createClient(), enabled);
}
