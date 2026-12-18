"use client";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { issueCheckinCodeAction } from "@/lib/check-in/actions";
import { CHECKIN_CODE_TTL_MS, formatCountdown, secondsLeft } from "@/lib/check-in/code";
import { useRouter } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

type Issued = { code: string; expiresAt: number; hostCheckedIn: boolean };

/**
 * 호스트의 체크인 코드(host_code, 04 S5, JT-404). 시트를 열면 코드를 받아(issue_checkin_code) 큰 글씨로 보여 주고
 * 10분 카운트다운을 돈다. 시트를 닫았다 열어도 유효한 동안은 같은 코드를 보여 준다(다시 발급하면 이전 코드가 무효가 되므로).
 * "New code"는 새로 발급한다. 만료 판단은 서버가 한다.
 * 발급하면 호스트 본인도 체크인된다(JT-404b): 처음 체크인된 순간 화면 데이터를 다시 읽어 카드에 반영한다.
 */
export function HostCodeButton({ slotId, group }: { slotId: string; group: string }) {
  const t = useTranslations("my.hostCode");
  const tErrors = useTranslations("errors");
  const [open, setOpen] = React.useState(false);
  const [issued, setIssued] = React.useState<Issued | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const router = useRouter();
  const [, startTransition] = React.useTransition();

  const left = issued ? secondsLeft(issued.expiresAt, now) : 0;
  const expired = issued !== null && left === 0;

  const request = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await issueCheckinCodeAction(slotId);
      if (result.kind === "issued") {
        const at = Date.now();
        setNow(at);
        const firstCheckIn = result.hostCheckedIn && !issued?.hostCheckedIn;
        setIssued({ code: result.code, expiresAt: at + CHECKIN_CODE_TTL_MS, hostCheckedIn: result.hostCheckedIn });
        if (firstCheckIn) startTransition(() => router.refresh());
      } else {
        setError(tErrors(`rpc.${result.message.key}`, result.message.values));
      }
    } catch {
      setError(tErrors("rpc.DEFAULT"));
    } finally {
      setPending(false);
    }
  };

  const show = async () => {
    setOpen(true);
    if (!issued || secondsLeft(issued.expiresAt, Date.now()) === 0) await request();
    else setNow(Date.now());
  };

  // 시트가 열려 있고 코드가 유효한 동안 1초마다 다시 그린다
  React.useEffect(() => {
    if (!open || !issued || expired) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, issued, expired]);

  return (
    <>
      <Button variant="secondary" className="w-full" onClick={show} data-testid="my-host-code">
        <KeyRound {...ICON_PROPS} className="size-5" />
        {t("show")}
      </Button>
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={t("title")}
        description={t("description", { group })}
        footer={
          <div className="flex flex-col gap-2">
            <Button
              variant={expired ? "primary" : "secondary"}
              className="w-full"
              disabled={pending}
              onClick={request}
            >
              {t("newCode")}
            </Button>
            <Button variant="quiet" offlineSafe className="w-full" onClick={() => setOpen(false)}>
              {t("close")}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col items-center gap-2 py-4 text-center" data-testid="host-code-panel">
          {issued ? (
            <>
              <p
                className={cn("text-code tabular-nums", expired ? "text-muted-foreground" : "text-ink")}
                aria-label={t("codeLabel", { digits: issued.code.split("").join(" ") })}
                data-testid="host-code"
                data-code={issued.code}
              >
                {issued.code}
              </p>
              <p className="text-label text-muted-foreground tabular-nums" role="timer" data-testid="host-code-timer">
                {t("expiresIn", { time: formatCountdown(left) })}
              </p>
              {issued.hostCheckedIn ? (
                <p className="text-label text-soju-700" data-testid="host-code-checked-in">
                  {t("checkedIn")}
                </p>
              ) : null}
              {expired ? (
                <p className="text-body-sm text-ink" role="status">
                  {t("expired")}
                </p>
              ) : null}
            </>
          ) : pending ? (
            <p className="text-body-sm text-muted-foreground" role="status">
              {t("loading")}
            </p>
          ) : null}
          {error ? (
            <p className="text-body-sm text-danger-600" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </BottomSheet>
    </>
  );
}
