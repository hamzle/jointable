import { loadEmailAlerts } from "@/lib/profile/flow";
import { createClient } from "@/lib/supabase/server";
import { EmailAlertsToggle } from "./email-alerts-toggle";

/** Me 화면의 이메일 알림 설정(JT-605). 로그인했을 때만 보인다 */
export async function EmailAlerts() {
  const enabled = await loadEmailAlerts(await createClient());
  if (enabled === null) return null;
  return <EmailAlertsToggle initial={enabled} />;
}
