import "server-only";
import { log } from "@/lib/log";
// Resend HTTP API로 한 통 보낸다(새 라이브러리 없이 fetch). 로그에는 상태 코드만 남긴다(주소·내용을 남기지 않음).
// Idempotency-Key로 같은 알림을 다시 시도해도 한 번만 발송된다.

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** List-Unsubscribe(원클릭, RFC 8058) */
  unsubscribeUrl: string;
};

const ENDPOINT = "https://api.resend.com/emails";

export async function sendWithResend(
  email: OutgoingEmail,
  { apiKey, from, idempotencyKey, fetchImpl = fetch }: { apiKey: string; from: string; idempotencyKey: string; fetchImpl?: typeof fetch },
): Promise<boolean> {
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
        headers: {
          "List-Unsubscribe": `<${email.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) log.error("email", "resend rejected", { status: response.status });
    return response.ok;
  } catch (cause) {
    log.error("email", "resend failed", { name: cause instanceof Error ? cause.name : "thrown" });
    return false;
  }
}
