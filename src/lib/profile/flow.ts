import "server-only";
// 내 프로필 설정(02 7절: users 본인 행, 칸 단위 GRANT). 사용자 세션으로 쓴다.
// locale: 이메일 알림 언어(JT-605). 로그인 직후와 언어를 바꿀 때 저장한다.
// email_notifications: 이메일 알림 수신(기본 켜짐).
// display_name·languages: Me 화면에서 수정(JT-505). 한 번에 한 칸만 update한다.
// 성별·국적·연령대는 GRANT가 없어 사용자가 바꿀 수 없다(고객지원으로 변경).
import { z } from "zod";

import { routing } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { displayNameError, languagesSchema, type DisplayNameError } from "./schema";
import { log } from "@/lib/log";

export type ProfileResult = { kind: "done" } | { kind: "failed"; key: "AUTH_REQUIRED" | "DEFAULT" };
export type DisplayNameResult =
  | { kind: "done"; displayName: string }
  | { kind: "invalid"; reason: DisplayNameError }
  | { kind: "failed"; key: "AUTH_REQUIRED" | "DEFAULT" };

const localeSchema = z.enum(routing.locales);

async function viewer(db: Db): Promise<string | null> {
  const { data: claims } = await db.auth.getClaims();
  return claims?.claims.sub ?? null;
}

export async function runSaveLocale(db: Db, locale: unknown): Promise<ProfileResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  const parsed = localeSchema.safeParse(locale);
  if (!parsed.success) return { kind: "failed", key: "DEFAULT" };
  const { error } = await db.from("users").update({ locale: parsed.data }).eq("id", userId);
  if (error) {
    log.error("profile", "locale failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done" };
}

export async function runSetEmailAlerts(db: Db, enabled: unknown): Promise<ProfileResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  if (typeof enabled !== "boolean") return { kind: "failed", key: "DEFAULT" };
  const { error } = await db.from("users").update({ email_notifications: enabled }).eq("id", userId);
  if (error) {
    log.error("profile", "email alerts failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done" };
}

/** 내 이메일 알림 설정. 로그인하지 않았으면 null */
export async function loadEmailAlerts(db: Db): Promise<boolean | null> {
  const userId = await viewer(db);
  if (!userId) return null;
  const { data, error } = await db.from("users").select("email_notifications").eq("id", userId).maybeSingle();
  if (error || !data) {
    if (error) log.error("profile", "email alerts load failed", { code: error.code });
    return null;
  }
  return data.email_notifications;
}

/** 표시 이름 저장. 앞뒤 공백을 지운 값을 display_name 칸에만 쓴다 */
export async function runSaveDisplayName(db: Db, name: unknown): Promise<DisplayNameResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  const reason = displayNameError(name);
  if (reason || typeof name !== "string") return { kind: "invalid", reason: reason ?? "required" };
  const displayName = name.trim();
  const { error } = await db.from("users").update({ display_name: displayName }).eq("id", userId);
  if (error) {
    // 23514: DB CHECK 위반(앱 검사와 어긋난 경우). 이름 값은 로그에 남기지 않는다
    log.error("profile", "display name failed", { code: error.code });
    return error.code === "23514" ? { kind: "invalid", reason: "invalid" } : { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done", displayName };
}

/** 사용 언어 저장. languages 칸에만 쓴다(1개 이상, 중복 없음) */
export async function runSaveLanguages(db: Db, languages: unknown): Promise<ProfileResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  const parsed = languagesSchema.safeParse(languages);
  if (!parsed.success) return { kind: "failed", key: "DEFAULT" };
  const { error } = await db.from("users").update({ languages: parsed.data }).eq("id", userId);
  if (error) {
    log.error("profile", "languages failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done" };
}

export type MyProfile = {
  displayName: string;
  nationality: string | null;
  ageGroup: string | null;
  gender: string | null;
  languages: string[];
};
export type MyProfileResult = { kind: "signedOut" } | { kind: "error" } | { kind: "ok"; profile: MyProfile };

/** Me 화면용 내 프로필(본인 행, users_select_self). 필요한 칸만 읽는다 */
export async function loadMyProfile(db: Db): Promise<MyProfileResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "signedOut" };
  const { data, error } = await db
    .from("users")
    .select("display_name, nationality, age_group, gender, languages")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) {
    if (error) log.error("profile", "load failed", { code: error.code });
    return { kind: "error" };
  }
  return {
    kind: "ok",
    profile: {
      displayName: data.display_name,
      nationality: data.nationality,
      ageGroup: data.age_group,
      gender: data.gender,
      languages: data.languages ?? [],
    },
  };
}
