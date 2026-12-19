import "server-only";
// 이메일 발송 설정(서버 전용 환경변수, .env.example). NEXT_PUBLIC_ 접두사를 쓰지 않는다.
// 값이 하나라도 없으면 발송하지 않는다(로컬·미설정 환경).

export type EmailConfig = {
  resendApiKey: string;
  from: string;
  /** 메일 속 링크의 기준 주소. 예: https://jointable.app (끝 / 없이) */
  appUrl: string;
  /** pg_cron → /api/cron/email 호출 인증(Vault email_cron_secret과 같은 값) */
  cronSecret: string;
  /** 원클릭 수신 거부 링크 서명 키 */
  linkSecret: string;
};

export function emailConfig(): EmailConfig | null {
  const resendApiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
  const cronSecret = process.env.EMAIL_CRON_SECRET;
  const linkSecret = process.env.EMAIL_LINK_SECRET;
  if (!resendApiKey || !from || !appUrl || !cronSecret || !linkSecret) return null;
  return { resendApiKey, from, appUrl, cronSecret, linkSecret };
}
