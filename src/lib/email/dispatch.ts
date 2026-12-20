import "server-only";
// 대기 중인 이메일 알림을 보낸다(JT-605). /api/cron/email이 service role 클라이언트로 부른다.
// claim_email_notifications → 문구용 조회(언어별) → Resend 발송 → finish_email_notification.
// 로그에는 건수와 단계만 남긴다(주소·이름·내용을 남기지 않음).
import { loadMessages } from "@/lib/i18n/messages";
import { routing, type Locale } from "@/lib/i18n/routing";
import { loadNotificationContext } from "@/lib/notifications/load";
import { notificationView } from "@/lib/notifications/view";
import type { Db } from "@/lib/rpc/call";
import type { EmailConfig } from "./config";
import { emailContent } from "./content";
import { sendWithResend, type OutgoingEmail } from "./resend";
import { unsubscribeUrl } from "./unsubscribe";
import { log } from "@/lib/log";

export const DISPATCH_BATCH = 50;

export type DispatchResult = { sent: number; failed: number };
export type Sender = (email: OutgoingEmail, idempotencyKey: string) => Promise<boolean>;

function toLocale(value: string): Locale {
  return (routing.locales as readonly string[]).includes(value) ? (value as Locale) : routing.defaultLocale;
}

export async function runEmailDispatch(admin: Db, config: EmailConfig, send?: Sender): Promise<DispatchResult> {
  const sender: Sender =
    send ?? ((email, key) => sendWithResend(email, { apiKey: config.resendApiKey, from: config.from, idempotencyKey: key }));

  const { data: rows, error } = await admin.rpc("claim_email_notifications", { p_limit: DISPATCH_BATCH });
  if (error) {
    log.error("email", "claim failed", { code: error.code });
    return { sent: 0, failed: 0 };
  }

  const result: DispatchResult = { sent: 0, failed: 0 };
  const byLocale = new Map<Locale, typeof rows>();
  for (const row of rows) {
    const locale = toLocale(row.out_locale);
    byLocale.set(locale, [...(byLocale.get(locale) ?? []), row]);
  }

  for (const [locale, group] of byLocale) {
    const messages = await loadMessages(locale);
    let ctx;
    try {
      ctx = await loadNotificationContext(admin, group.map((r) => ({ payload: r.out_payload })), locale);
    } catch {
      log.error("email", "context failed");
      for (const row of group) await finish(admin, row.out_id, false, result);
      continue;
    }
    for (const row of group) {
      const view = notificationView(
        { id: row.out_id, type: row.out_type, payload: row.out_payload, read_at: null, created_at: row.out_created_at },
        ctx,
      );
      const unsubscribe = unsubscribeUrl(config.appUrl, row.out_user_id, config.linkSecret);
      const content = emailContent({ view, locale, messages, appUrl: config.appUrl, unsubscribeUrl: unsubscribe });
      const ok = await sender({ to: row.out_email, ...content, unsubscribeUrl: unsubscribe }, `notification-${row.out_id}`);
      await finish(admin, row.out_id, ok, result);
    }
  }
  return result;
}

async function finish(admin: Db, id: string, sent: boolean, result: DispatchResult) {
  const { error } = await admin.rpc("finish_email_notification", { p_id: id, p_sent: sent });
  if (error) log.error("email", "finish failed", { code: error.code });
  if (sent) result.sent += 1;
  else result.failed += 1;
}
