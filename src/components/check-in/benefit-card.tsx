"use client";

import { Gift, Lock, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import type { BenefitView } from "@/lib/check-in/benefit";
import { clockLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";

/**
 * 혜택 카드(05 6.7 BenefitCard, JT-406). locked(회색, 남은 인원) / active(soju 테두리, "Show to staff") / used(회색, 사용 시각).
 * checkedIn은 실시간 체크인 인원: locked의 남은 인원을 여기서 계산한다.
 */
export function BenefitCard({ benefit, checkedIn, venue }: { benefit: BenefitView; checkedIn: number; venue: string }) {
  const t = useTranslations("checkIn.benefit");
  const locale = useLocale();
  const active = benefit.state === "active";

  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-card border p-4",
        active ? "border-2 border-primary bg-surface" : "border-border bg-surface-sunken",
      )}
      data-testid="benefit-card"
      data-state={benefit.state}
    >
      <div className="flex items-start gap-3">
        {benefit.state === "locked" ? (
          <Lock {...ICON_PROPS} className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        ) : (
          <Gift
            {...ICON_PROPS}
            className={cn("mt-0.5 size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")}
          />
        )}
        <div className="flex min-w-0 flex-col gap-1">
          {venue ? <p className="text-caption text-muted-foreground">{t("label", { venue })}</p> : null}
          <p className={cn("text-body", active ? "text-ink" : "text-muted-foreground")}>{benefit.text}</p>
          {benefit.state === "locked" ? (
            <p className="text-body-sm text-muted-foreground" data-testid="benefit-locked">
              {t("locked", { n: Math.max(benefit.minCheckedIn - checkedIn, 1) })}
            </p>
          ) : null}
          {benefit.state === "used" ? (
            <p className="text-body-sm text-muted-foreground" data-testid="benefit-used">
              {t("used", { time: timeLabel(new Date(benefit.redeemedAt), locale) })}
            </p>
          ) : null}
        </div>
      </div>
      {active ? <StaffView text={benefit.text} venue={venue} /> : null}
    </section>
  );
}

/** 초 단위 현재 시각. 전체 화면이 열려 있는 동안만 마운트되어 1초마다 갱신한다 */
function StaffClock() {
  const t = useTranslations("checkIn.benefit");
  const locale = useLocale();
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const time = clockLabel(now, locale);
  return (
    <p className="text-code tabular-nums text-primary" aria-label={t("clock", { time })} data-testid="staff-clock">
      {time}
    </p>
  );
}

/**
 * "Show to staff" 전체 화면(04 S5): 혜택 문구(내 언어)와 초 단위 현재 시각.
 * 사용 처리는 직원 확인 후 서버가 기록한다(JT-407). 이 화면은 보여 주기만 한다.
 */
function StaffView({ text, venue }: { text: string; venue: string }) {
  const t = useTranslations("checkIn.benefit");
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button className="w-full" offlineSafe>{t("show")}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col bg-surface px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          aria-describedby={undefined}
          data-testid="staff-view"
        >
          <div className="flex justify-end">
            <Dialog.Close asChild>
              <Button variant="quiet" size="icon" offlineSafe aria-label={t("close")}>
                <X {...ICON_PROPS} className="size-6" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
            <Dialog.Title className="text-body-sm text-muted-foreground">{t("staffTitle")}</Dialog.Title>
            {venue ? <p className="text-title text-ink">{venue}</p> : null}
            <p className="text-title-lg text-ink">{text}</p>
            <StaffClock />
            <p className="text-body-sm text-muted-foreground">{t("staffHint")}</p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
