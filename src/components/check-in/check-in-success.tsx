"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { reachesLockedBenefit, type BenefitView } from "@/lib/check-in/benefit";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { useSlotUpdates } from "@/lib/realtime/use-slot-updates";
import { BenefitCard, type StaffKo } from "./benefit-card";

export type CheckInSuccessProps = {
  slotId: string;
  venue: string;
  /** 서버가 읽은 체크인 인원(checked_in_count)과 참여 인원(joined_count) */
  checkedIn: number;
  total: number;
  /** host_code 모임의 방문 인증 기준 인원(BR-22). venue_qr이면 null */
  visitThreshold: number | null;
  benefits: BenefitView[];
  /** 직원 PIN 칸의 한국어 문구(화면 언어가 한국어면 null) */
  staffKo: StaffKo | null;
};

/**
 * 체크인 성공 화면(04 S5, JT-406): "You're checked in" + "N of M checked in" + 혜택 카드.
 * 인원은 slots Realtime(checked_in_count)으로 갱신한다(participants는 구독하지 않음).
 * 실시간 인원이 잠긴 혜택의 기준에 닿으면 서버 컴포넌트를 다시 조회해(router.refresh) 내 발급 행을 다시 읽는다.
 */
export function CheckInSuccess({ slotId, venue, checkedIn, total, visitThreshold, benefits, staffKo }: CheckInSuccessProps) {
  const t = useTranslations("checkIn");
  const router = useRouter();
  const [live, setLive] = React.useState<{ checked: number; total: number } | null>(null);

  const liveStatus = useSlotUpdates([slotId], (change) => {
    if (change.checked_in_count === undefined) return;
    setLive({ checked: change.checked_in_count, total: change.joined_count });
  });

  // 체크인 인원은 줄지 않는다: 늦게 온 이벤트나 다시 읽은 값 중 큰 쪽을 쓴다
  const count = Math.max(checkedIn, live?.checked ?? 0);
  const shownTotal = Math.max(live?.total ?? total, count);

  const refreshedFor = React.useRef(0);
  React.useEffect(() => {
    if (!reachesLockedBenefit(benefits, count) || refreshedFor.current >= count) return;
    refreshedFor.current = count;
    router.refresh();
  }, [benefits, count, router]);

  const pending = visitThreshold !== null && count < visitThreshold;

  return (
    <div className="flex flex-col gap-4" data-live={liveStatus}>
      <div className="flex flex-col items-center px-4 pt-8 pb-2 text-center">
        <CircleCheck {...ICON_PROPS} className="size-10 text-primary" />
        <p className="mt-4 text-title text-ink" role="status">
          {t("done.title")}
        </p>
        <p className="mt-1 text-body-sm text-muted-foreground" aria-live="polite" data-testid="checked-in-count">
          {t("done.count", { checked: count, total: shownTotal })}
        </p>
        {pending ? (
          <p className="mt-1 text-body-sm text-muted-foreground" data-testid="visit-pending">
            {t("code.visitPending", { n: visitThreshold })}
          </p>
        ) : null}
      </div>
      {benefits.map((benefit) => (
        <BenefitCard key={benefit.id} slotId={slotId} benefit={benefit} checkedIn={count} venue={venue} staffKo={staffKo} />
      ))}
      <Button asChild variant="secondary" className="mt-2 w-full">
        <Link href="/my">{t("back")}</Link>
      </Button>
    </div>
  );
}
