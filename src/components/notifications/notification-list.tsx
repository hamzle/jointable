"use client";

import { Bell } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/notifications/read";
import type { NotificationView } from "@/lib/notifications/view";
import { useNotificationChanges } from "@/lib/realtime/use-notification-changes";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * 알림 목록(04 S7, JT-601). 서버가 읽은 목록을 보여 주고, 내 알림이 바뀌면(Realtime) 서버 컴포넌트를 다시 조회한다.
 * 읽지 않은 알림은 indigo 점과 굵은 문구. 누르면 읽음으로 바꾸고 이동한다. "Mark all as read"는 read_at만 채운다.
 */
export function NotificationList({ userId, items, now }: { userId: string; items: NotificationView[]; now: string }) {
  const t = useTranslations("notifications");
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const live = useNotificationChanges(userId, () => router.refresh());
  const anyUnread = items.some((item) => item.unread);

  async function markAll() {
    const ok = await markAllNotificationsRead(createClient(), userId);
    setError(ok ? null : t("markError"));
    if (ok) router.refresh();
  }

  return (
    <div className="flex flex-col gap-3" data-live={live}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        {anyUnread ? (
          <Button variant="quiet" size="sm" onClick={markAll}>
            {t("markAll")}
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <EmptyState icon={Bell} title={t("empty")} />
      ) : (
        <ul className="flex flex-col divide-y divide-border" data-testid="notification-list">
          {items.map((item) => (
            <li key={item.id}>
              <NotificationItem item={item} now={now} onError={() => setError(t("markError"))} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NotificationItem({ item, now, onError }: { item: NotificationView; now: string; onError: () => void }) {
  const t = useTranslations("notifications");
  const tCard = useTranslations("slotCard");
  const locale = useLocale();
  const router = useRouter();
  const v = item.values;
  const title = v.title ?? t("untitled", { group: v.group });
  const text =
    item.type === "unknown"
      ? t("types.unknown")
      : t(`types.${item.type}`, {
          title,
          group: v.group,
          n: v.n,
          venue: v.venue ?? t("somePlace"),
          place: v.place ?? t("somePlace"),
          platform: v.platform,
          // 리마인더(I-7): 시작 시각(서울). 모임을 읽을 수 없으면 "곧" 문구
          time: v.start ? timeLabel(new Date(v.start), locale) : "none",
        });

  const created = new Date(item.createdAt);
  const day = dayLabel(created, new Date(now), locale);
  const when = `${day.kind === "date" ? day.text : tCard(day.kind)} ${timeLabel(created, locale)}`;

  // 읽지 않은 알림만 갱신한다. 실패해도 이동은 막지 않는다(다음 조회 때 다시 보인다)
  const markRead = async () => {
    if (!item.unread) return;
    const ok = await markNotificationRead(createClient(), item.id);
    if (!ok) onError();
    else if (!item.href) router.refresh();
  };

  const body = (
    <>
      <span
        aria-hidden
        className={cn("mt-2 size-2 shrink-0 rounded-full", item.unread ? "bg-indigo-600" : "bg-transparent")}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        {item.unread ? <span className="sr-only">{t("unread")}</span> : null}
        <span className={cn("text-body text-ink", item.unread && "font-semibold")}>{text}</span>
        <span className="text-caption text-muted-foreground">{when}</span>
      </span>
    </>
  );
  const rowClass = "flex min-h-11 w-full items-start gap-3 py-3";

  return item.href ? (
    <Link href={item.href} className={rowClass} data-testid="notification" data-unread={item.unread} onClick={() => void markRead()}>
      {body}
    </Link>
  ) : (
    <button type="button" className={rowClass} data-testid="notification" data-unread={item.unread} onClick={() => void markRead()}>
      {body}
    </button>
  );
}
