import { ChevronRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmailAlerts } from "@/components/me/email-alerts";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";

// 탭 자리만 잡아 둔 화면. 프로필 내용과 로그인 확인은 해당 백로그 항목에서 만든다.
// 차단 목록(/me/blocks, JT-603)으로 가는 줄과 이메일 알림 설정(JT-605, 로그인 시)이 있다.
export default async function MePage({ params }: PageProps<"/[locale]/me">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("tabs");
  const tBlocks = await getTranslations("blocks");

  return (
    <main className="flex flex-col gap-4 px-4 py-6">
      <h1 className="text-title-lg">{t("me")}</h1>
      <nav className="rounded-card border border-border bg-surface">
        <Link href="/me/blocks" className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-body text-ink">
          {tBlocks("link")}
          <ChevronRight {...ICON_PROPS} className="size-5 text-muted-foreground" />
        </Link>
      </nav>
      <Suspense fallback={null}>
        <EmailAlertsContent />
      </Suspense>
    </main>
  );
}

async function EmailAlertsContent() {
  await connection();
  return <EmailAlerts />;
}
