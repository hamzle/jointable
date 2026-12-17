import type { Messages } from "./lib/i18n/messages";
import type { routing } from "./lib/i18n/routing";

// next-intl 키·로케일 타입 검사: 없는 키를 쓰면 typecheck가 실패한다.
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: Messages;
  }
}
