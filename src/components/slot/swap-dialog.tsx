"use client";

import { useLocale, useTranslations } from "next-intl";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { TIME_ZONE } from "@/lib/i18n/routing";
import type { Booking } from "@/lib/slot/card-action";

/**
 * 교체 확인 대화상자(04 S3)의 틀. 사전 감지("Swap and join")나 서버의 TIME_CONFLICT로 열린다.
 * "Swap and join"(join_slot p_swap=true)은 JT-209에서 붙인다. 지금은 겹치는 일정을 보여 주고 "Keep my table"만 둔다.
 */
export function SwapDialog({
  open,
  onOpenChange,
  group,
  booking,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: string;
  /** 겹치는 내 일정. 서버가 알려 준 모임을 내 일정에서 찾지 못하면 null */
  booking: Booking | null;
}) {
  const t = useTranslations("swap");
  const locale = useLocale();
  const timeRange = booking
    ? new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatRange(
        new Date(booking.startTime),
        new Date(booking.endTime),
      )
    : null;

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("title", { group })}
      footer={
        <Button variant="secondary" offlineSafe className="w-full" onClick={() => onOpenChange(false)}>
          {t("keep", { group })}
        </Button>
      }
    >
      <div className="flex flex-col gap-2 text-body text-ink" data-testid="swap-dialog">
        {booking && timeRange ? (
          <p>
            {t("booked", { window: timeRange })}
            <br />
            <span className="text-label">“{booking.title}”</span>
          </p>
        ) : null}
        <p className="text-muted-foreground">{t("body", { group })}</p>
      </div>
    </BottomSheet>
  );
}
