import "server-only";
// 원클릭 수신 거부 링크: /api/email/unsubscribe?u=<user_id>&t=<HMAC-SHA256(user_id)>. 서명 키는 EMAIL_LINK_SECRET.
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const userIdSchema = z.guid();

function sign(userId: string, secret: string): string {
  return createHmac("sha256", secret).update(`unsubscribe:${userId}`).digest("base64url");
}

export function unsubscribeUrl(appUrl: string, userId: string, secret: string): string {
  const url = new URL("/api/email/unsubscribe", appUrl);
  url.searchParams.set("u", userId);
  url.searchParams.set("t", sign(userId, secret));
  return url.toString();
}

/** 서명이 맞으면 user_id, 아니면 null */
export function verifyUnsubscribe(userId: string | null, token: string | null, secret: string): string | null {
  const parsed = userIdSchema.safeParse(userId);
  if (!parsed.success || !token) return null;
  const expected = Buffer.from(sign(parsed.data, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? parsed.data : null;
}
