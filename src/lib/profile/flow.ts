import "server-only";
// 내 프로필 설정(02 7절: users 본인 행, 칸 단위 GRANT). 사용자 세션으로 쓴다.
// locale: 이메일 알림 언어(JT-605). 로그인 직후와 언어를 바꿀 때 저장한다.
// email_notifications: 이메일 알림 수신(기본 켜짐).
import { z } from "zod";

import { routing } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";

export type ProfileResult = { kind: "done" } | { kind: "failed"; key: "AUTH_REQUIRED" | "DEFAULT" };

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
    console.error("[profile] locale failed", error.code);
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
    console.error("[profile] email alerts failed", error.code);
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
    if (error) console.error("[profile] email alerts load failed", error.code);
    return null;
  }
  return data.email_notifications;
}
