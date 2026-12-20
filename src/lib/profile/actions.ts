"use server";

import { createClient } from "@/lib/supabase/server";
import {
  runSaveDisplayName,
  runSaveLanguages,
  runSaveLocale,
  runSetEmailAlerts,
  type DisplayNameResult,
  type ProfileResult,
} from "./flow";

/** 앱 언어 저장(이메일 알림 언어, JT-605). 로그인하지 않았으면 아무것도 하지 않는다 */
export async function saveLocaleAction(locale: unknown): Promise<ProfileResult> {
  return runSaveLocale(await createClient(), locale);
}

/** Me 화면의 이메일 알림 토글(JT-605) */
export async function setEmailAlertsAction(enabled: unknown): Promise<ProfileResult> {
  return runSetEmailAlerts(await createClient(), enabled);
}

/** Me 화면의 표시 이름 저장(JT-505) */
export async function saveDisplayNameAction(name: unknown): Promise<DisplayNameResult> {
  return runSaveDisplayName(await createClient(), name);
}

/** Me 화면의 사용 언어 저장(JT-505) */
export async function saveLanguagesAction(languages: unknown): Promise<ProfileResult> {
  return runSaveLanguages(await createClient(), languages);
}
