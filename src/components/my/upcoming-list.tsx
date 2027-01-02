"use client";

import { ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { LeaveButton } from "@/components/slot-detail/leave-button";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { StatusPill, type PillStatus } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { checkinState, hostCodeAvailable, nextBoundary, untilStart } from "@/lib/my/checkin";
import type { MyItem } from "@/lib/my/schedule";
import { useClock } from "@/lib/my/use-clock";
import { useSlotUpdates, type SlotChange } from "@/lib/realtime/use-slot-updates";
import { setSocialSharingAction } from "@/lib/slot/actions";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { HostCodeButton } from "./host-code-button";

/**
 * 내 일정의 Upcoming(04 S5). 좌석 수와 상태는 slots Realtime으로 갱신한다(participants는 구독하지 않는다).
 * 체크인 버튼·남은 시간은 기기 시계로 다시 계산한다(useClock). 판단은 서버가 한다.
 */
export function UpcomingList({ items, hasLink, now }: { items: MyItem[]; hasLink: boolean; now: string }) {
  const [live, setLive] = React.useState<Record<string, SlotChange>>({});
  const liveStatus = useSlotUpdates(
    items.map((i) => i.slotId),
    (change) => setLive((current) => ({ ...current, [change.id]: change })),
  );
  return (
    // 구독 상태는 data-live 속성으로 남긴다(테스트와 디버깅용)
    <ul className="flex flex-col gap-3" data-testid="my-upcoming" data-live={liveStatus}>
      {items.map((item) => {
        const change = live[item.slotId];
        const merged = change ? { ...item, slotStatus: change.status, joined: change.joined_count } : item;
        return (
          <li key={item.slotId}>
            <UpcomingCard item={merged} hasLink={hasLink} serverNow={now} />
          </li>
        );
      })}
    </ul>
  );
}

const PILL: readonly string[] = ["open", "confirmed", "full", "cancelled"];

function UpcomingCard({ item, hasLink, serverNow }: { item: MyItem; hasLink: boolean; serverNow: string }) {
  const t = useTranslations("my");
  const tCard = useTranslations("slotCard");
  const tShare = useTranslations("slotDetail.share");
  const locale = useLocale();
  const slot = { status: item.slotStatus, start: item.start, end: item.end };
  const now = useClock(serverNow, (at) => nextBoundary(slot, at));
  const start = new Date(item.start);
  const day = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return label.kind === "date" ? label.text : tCard(label.kind);
  };
  const until = untilStart(item.start, now);
  const state = checkinState(slot, item.participantStatus, now);
  const reasonId = `checkin-${item.slotId}`;
  const hostCode = hostCodeAvailable({ ...slot, hosting: item.hosting, checkinMethod: item.checkinMethod }, now);

  return (
    <article
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      data-testid="my-card"
      data-slot-id={item.slotId}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-time text-ink tabular-nums">{timeLabel(start, locale)}</span>
          <span className="text-body-sm text-muted-foreground" data-testid="my-until">
            {until === null
              ? t("happening")
              : until.hours > 0
                ? t("startsInHours", { day: day(start), hours: until.hours, minutes: until.minutes })
                : t("startsInMinutes", { day: day(start), minutes: until.minutes })}
          </span>
        </div>
        {PILL.includes(item.slotStatus) ? (
          <StatusPill status={item.slotStatus as PillStatus} needed={Math.max(0, item.min - item.joined)} />
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <Link href={`/slots/${item.slotId}`} className="flex min-h-11 items-center text-title text-ink underline-offset-4 hover:underline">
          {item.title}
        </Link>
        {item.venue ? <p className="text-body-sm text-muted-foreground">{item.venue}</p> : null}
        {item.hosting ? (
          <p className="flex items-center gap-1 text-caption text-soju-700">
            <ShieldCheck {...ICON_PROPS} className="size-4" />
            {t("hosting", { group: item.group })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        {hostCode ? <HostCodeButton slotId={item.slotId} group={item.group} /> : null}
        {/* host_code 호스트는 코드를 받으면 체크인된다(JT-404b): 창이 열려 있으면 Check in 버튼 대신 코드 버튼만 */}
        {hostCode && state.kind === "ready" ? null : state.kind === "checkedIn" ? (
          <p className="text-label text-soju-700" data-testid="my-checked-in">
            {t("checkedIn")}
          </p>
        ) : state.kind === "ready" ? (
          <Button asChild className="w-full">
            <Link href={`/slots/${item.slotId}/check-in`}>{t("checkIn")}</Link>
          </Button>
        ) : (
          <>
            <Button className="w-full" disabled aria-describedby={reasonId} data-testid="my-checkin-disabled">
              {t("checkIn")}
            </Button>
            <p id={reasonId} className="text-body-sm text-muted-foreground" data-testid="my-checkin-reason">
              {state.kind === "notConfirmed"
                ? t("notConfirmed", { group: item.group })
                : state.kind === "opensAt"
                  ? dayLabel(state.at, now, locale).kind === "today"
                    ? t("opensAt", { time: timeLabel(state.at, locale) })
                    : t("opensOn", { day: day(state.at), time: timeLabel(state.at, locale) })
                  : t("closed", { group: item.group })}
            </p>
          </>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        {item.hosting ? (
          // 호스트 계정은 항상 공개(D-21, JT-311)
          <p className="text-body-sm text-muted-foreground" data-testid="my-share-host-note">
            {tShare("host")}
          </p>
        ) : (
          <MyShareToggle item={item} hasLink={hasLink} started={until === null} />
        )}
        {state.kind !== "checkedIn" ? (
          <LeaveButton
            slotId={item.slotId}
            group={item.group}
            cancelDeadline={item.cancelDeadline}
            hosting={item.hosting}
            joined={item.joined}
            cancelledHref="/my"
          />
        ) : null}
      </div>
    </article>
  );
}

/**
 * 모임별 SNS 공개(01 BR-16, 상세의 ShareToggle과 같은 규칙). 낙관적 UI 없이 응답 후 다시 조회한다.
 * SNS 미연결이거나 시작 후에는 켤 수 없고, 켜져 있으면 끌 수는 있다.
 */
function MyShareToggle({ item, hasLink, started }: { item: MyItem; hasLink: boolean; started: boolean }) {
  const t = useTranslations("slotDetail.share");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();
  const signIn = useSignInPrompt();
  const [pending, setPending] = React.useState(false);
  const checked = item.shareSocial;
  const blockedOn = !hasLink ? "noLink" : started ? "started" : null;
  const hintId = `share-${item.slotId}`;

  const onChange = async (next: boolean) => {
    if (pending || (next && blockedOn)) return;
    setPending(true);
    try {
      const result = await setSocialSharingAction(item.slotId, next);
      switch (result.kind) {
        case "saved":
          toast.show({ message: result.share ? t("on", { group: item.group }) : t("off", { group: item.group }) });
          break;
        case "signedOut":
          signIn.open({ kind: "navigate", to: "/my" });
          break;
        case "failed": {
          const { message } = result;
          toast.show({
            tone: "error",
            message: message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"),
          });
          break;
        }
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-0.5">
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-body text-ink has-disabled:cursor-not-allowed has-disabled:text-muted-foreground">
        <input
          type="checkbox"
          checked={checked}
          disabled={!checked && blockedOn !== null}
          aria-busy={pending || undefined}
          aria-describedby={hintId}
          onChange={(event) => void onChange(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-(--jt-soju-700)"
        />
        {t("label", { group: item.group })}
      </label>
      <p id={hintId} className="pl-8 text-body-sm text-muted-foreground">
        {blockedOn === "noLink" && !checked
          ? t("noAccount")
          : blockedOn === "started" && !checked
            ? t("started", { group: item.group })
            : t("hint")}
      </p>
    </div>
  );
}
