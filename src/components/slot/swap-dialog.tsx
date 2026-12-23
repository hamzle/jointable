"use client";

import { useLocale, useTranslations } from "next-intl";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { TIME_ZONE } from "@/lib/i18n/routing";
import type { Booking } from "@/lib/slot/card-action";

/**
 * 교체 확인 대화상자(04 S3). 사전 감지("Swap and join")나 서버의 TIME_CONFLICT로 열린다.
 * "Swap and join"은 onSwap(join_slot p_swap=true)을 부르고, 응답이 올 때까지 버튼이 처리 중으로 남는다.
 * "Keep my table"은 아무것도 바꾸지 않고 닫는다.
 * 겹치는 일정의 취소 마감이 지났으면 교체가 늦은 취소가 된다고 알린다(D-9 G7, 판단은 join_slot이 한다).
 */
export function SwapDialog({
  open,
  onOpenChange,
  group,
  booking,
  lateCancel = false,
  onSwap,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: string;
  /** 겹치는 내 일정. 서버가 알려 준 모임을 내 일정에서 찾지 못하면 null */
  booking: Booking | null;
  /** 겹치는 일정의 취소 마감이 지나 교체가 늦은 취소가 되는지(여는 쪽이 판단, D-9 G7) */
  lateCancel?: boolean;
  /** "Swap and join": 결과를 반영하고 끝나는 Promise(그동안 버튼은 처리 중) */
  onSwap: () => Promise<void>;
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
        <div className="flex flex-col gap-2">
          <Button className="w-full" onClick={onSwap}>
            {t("confirm")}
          </Button>
          <Button variant="secondary" offlineSafe className="w-full" onClick={() => onOpenChange(false)}>
            {t("keep", { group })}
          </Button>
        </div>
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
        {lateCancel ? (
          <p className="text-label text-ink" data-testid="swap-late-cancel">
            {t("lateCancel", { group })}
          </p>
        ) : null}
      </div>
    </BottomSheet>
  );
}
