import { Clock, KeyRound, UserX } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { MyError, MySignedOut } from "@/components/my/my-states";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { BenefitView } from "@/lib/check-in/benefit";
import { CheckInLoadError, loadCheckInTarget, loadMyBenefits, type CheckInTarget } from "@/lib/check-in/load";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { checkinState } from "@/lib/my/checkin";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { createClient } from "@/lib/supabase/server";
import { CheckInSuccess } from "./check-in-success";
import { CodeEntry } from "./code-entry";
import { QrScanner } from "./qr-scanner";
import { log } from "@/lib/log";

/**
 * 체크인 화면(04 S5). 요청 시점에 세션으로 내 참가 정보를 읽고 상태별로 보여 준다.
 * 버튼 표시는 보조 수단이고, 체크인 가능 여부는 서버(Route Handler + perform_check_in)가 다시 판단한다.
 * 체크인 방식은 슬롯 값(checkin_method)으로 정한다(카테고리로 분기하지 않음).
 */
export async function CheckInScreen({ slotId, locale }: { slotId: string; locale: Locale }) {
  await connection();
  const now = new Date();
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <MySignedOut />;

  let target: CheckInTarget | null;
  try {
    target = await loadCheckInTarget(db, { userId, slotId, locale });
  } catch (error) {
    log.error("check-in", "load failed", { code: error instanceof CheckInLoadError ? error.code : "thrown" });
    return <MyError />;
  }

  const t = await getTranslations("checkIn");
  const tMy = await getTranslations("my");
  const tErrors = await getTranslations("errors");
  const tCard = await getTranslations("slotCard");
  const back = (
    <Button asChild variant="secondary">
      <Link href="/my">{t("back")}</Link>
    </Button>
  );

  if (!target) {
    return (
      <>
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <EmptyState icon={UserX} title={tErrors("rpc.NOT_JOINED")} action={back} />
      </>
    );
  }

  const state = checkinState({ status: target.slotStatus, start: target.start, end: target.end }, target.participantStatus, now);
  const heading = (
    <header className="flex flex-col gap-1">
      <h1 className="text-title-lg text-ink">{t("title")}</h1>
      <p className="text-body-sm text-muted-foreground" data-testid="check-in-target">
        {target.title}
        {target.venue ? <span className="block">{target.venue}</span> : null}
      </p>
    </header>
  );

  if (state.kind === "checkedIn") {
    // 성공 화면(JT-406): 인원 + 혜택 카드. 스캔·코드 입력이 성공하면 이 화면을 다시 조회해 여기로 온다
    let benefits: BenefitView[];
    try {
      benefits = await loadMyBenefits(db, { target, locale, now });
    } catch (error) {
      log.error("check-in", "benefits load failed", { code: error instanceof CheckInLoadError ? error.code : "thrown" });
      return <MyError />;
    }
    // 직원이 넣는 PIN 칸은 화면 언어와 함께 한국어로도 보인다(직원 확인, JT-407)
    const staffKo =
      locale === "ko"
        ? null
        : await getTranslations({ locale: "ko", namespace: "checkIn.benefit" }).then((ko) => ({
            pinLabel: ko("pinLabel"),
            pinHint: ko("pinHint"),
          }));
    return (
      <>
        {heading}
        <CheckInSuccess
          slotId={target.slotId}
          venue={target.venue}
          checkedIn={target.checkedInCount}
          total={target.joinedCount}
          visitThreshold={target.checkinMethod === "venue_qr" ? null : target.min}
          benefits={benefits}
          staffKo={staffKo}
        />
      </>
    );
  }

  if (state.kind !== "ready") {
    let reason: string;
    if (state.kind === "notConfirmed") reason = tMy("notConfirmed", { group: target.group });
    else if (state.kind === "closed") reason = tMy("closed", { group: target.group });
    else {
      const day = dayLabel(state.at, now, locale);
      const time = timeLabel(state.at, locale);
      reason =
        day.kind === "today"
          ? tMy("opensAt", { time })
          : tMy("opensOn", { day: day.kind === "date" ? day.text : tCard(day.kind), time });
    }
    return (
      <>
        {heading}
        <EmptyState icon={Clock} title={<span data-testid="check-in-reason">{reason}</span>} action={back} />
      </>
    );
  }

  if (target.checkinMethod !== "venue_qr") {
    // host_code: 참가자는 호스트가 보여 주는 코드를 입력한다(JT-405). 호스트는 코드를 받으면 체크인된다(JT-404b)
    return (
      <>
        {heading}
        {target.hosting ? (
          <EmptyState icon={KeyRound} title={t("hostCode")} action={back} />
        ) : (
          <CodeEntry slotId={target.slotId} min={target.min} />
        )}
      </>
    );
  }

  return (
    <>
      {heading}
      <QrScanner slotId={target.slotId} venue={target.venue} group={target.group} />
    </>
  );
}
