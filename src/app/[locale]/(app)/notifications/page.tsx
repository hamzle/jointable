import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { NotificationList } from "@/components/notifications/notification-list";
import { NotificationsError, NotificationsSignedOut } from "@/components/notifications/notification-states";
import type { Locale } from "@/lib/i18n/routing";
import { loadNotifications, NotificationsLoadError } from "@/lib/notifications/load";
import type { NotificationView } from "@/lib/notifications/view";
import { createClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";

// 알림 센터(04 S7, JT-601). 요청 시점에 세션으로 내 알림을 읽고, 바뀌면(Realtime) 다시 조회한다.
export default async function NotificationsPage({ params }: PageProps<"/[locale]/notifications">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);

  return (
    <main className="flex flex-col gap-3 px-4 py-6">
      <Suspense fallback={<NotificationsSkeleton />}>
        <NotificationsContent locale={locale} />
      </Suspense>
    </main>
  );
}

async function NotificationsContent({ locale }: { locale: string }) {
  await connection();
  const now = new Date();
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  const t = await getTranslations("notifications");
  if (!userId) {
    return (
      <>
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <NotificationsSignedOut />
      </>
    );
  }

  let items: NotificationView[];
  try {
    items = await loadNotifications(db, { userId, locale });
  } catch (error) {
    log.error("notifications", "load failed", { code: error instanceof NotificationsLoadError ? error.code : "thrown" });
    return (
      <>
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <NotificationsError />
      </>
    );
  }
  return <NotificationList userId={userId} items={items} now={now.toISOString()} />;
}

/** 로딩: 제목 줄과 알림 몇 줄 자리 (문구 없이: 로케일은 Suspense 안에서 정해진다) */
function NotificationsSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="h-7 w-32 rounded-chip bg-surface-sunken" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-14 w-full rounded-card bg-surface-sunken" />
      ))}
    </div>
  );
}
