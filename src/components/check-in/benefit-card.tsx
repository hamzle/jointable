"use client";

import { CircleCheck, Gift, Lock, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { redeemBenefitAction } from "@/lib/check-in/actions";
import type { BenefitView } from "@/lib/check-in/benefit";
import { useRouter } from "@/lib/i18n/navigation";
import { clockLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";

/** 직원 PIN 칸의 한국어 문구. 화면 언어가 한국어가 아니면 함께 보인다 */
export type StaffKo = { pinLabel: string; pinHint: string };

const PIN_LENGTH = 6;

/**
 * 혜택 카드(05 6.7 BenefitCard, JT-406). locked(회색, 남은 인원) / active(soju 테두리, "Show to staff") / used(회색, 사용 시각).
 * checkedIn은 실시간 체크인 인원: locked의 남은 인원을 여기서 계산한다.
 */
export function BenefitCard({
  slotId,
  benefit,
  checkedIn,
  venue,
  staffKo,
}: {
  slotId: string;
  benefit: BenefitView;
  checkedIn: number;
  venue: string;
  staffKo: StaffKo | null;
}) {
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
      {active ? <StaffView slotId={slotId} benefitId={benefit.id} text={benefit.text} venue={venue} staffKo={staffKo} /> : null}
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
 * "Show to staff" 전체 화면(04 S5): 혜택 문구(내 언어)와 초 단위 현재 시각, 직원 PIN 칸(D-14).
 * 직원이 장소 PIN을 넣으면 서버가 확인하고 사용 처리한다(JT-407). 확인되면 닫을 때 화면을 다시 읽어 used로 바뀐다.
 */
function StaffView({
  slotId,
  benefitId,
  text,
  venue,
  staffKo,
}: {
  slotId: string;
  benefitId: string;
  text: string;
  venue: string;
  staffKo: StaffKo | null;
}) {
  const t = useTranslations("checkIn.benefit");
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next && confirmed) router.refresh();
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button className="w-full" offlineSafe>{t("show")}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-surface px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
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
          {confirmed ? (
            <div className="flex flex-col gap-3 pt-6">
              <p className="flex items-center justify-center gap-2 text-body text-ink" role="status" data-testid="staff-confirmed">
                <CircleCheck {...ICON_PROPS} className="size-5 shrink-0 text-primary" />
                {t("confirmed")}
              </p>
              <Dialog.Close asChild>
                <Button className="w-full">{t("done")}</Button>
              </Dialog.Close>
            </div>
          ) : (
            <StaffPinForm slotId={slotId} benefitId={benefitId} staffKo={staffKo} onConfirmed={() => setConfirmed(true)} />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** 직원 PIN 입력(D-14). 손님 화면에 보이지 않게 가린 6자리 숫자 칸. 결과 판단은 서버가 한다 */
function StaffPinForm({
  slotId,
  benefitId,
  staffKo,
  onConfirmed,
}: {
  slotId: string;
  benefitId: string;
  staffKo: StaffKo | null;
  onConfirmed: () => void;
}) {
  const t = useTranslations("checkIn.benefit");
  const tErrors = useTranslations("errors.rpc");
  const [pin, setPin] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const baseId = React.useId();
  const [titleId, inputId, hintId, errorId] = ["title", "pin", "hint", "error"].map((part) => `${baseId}-${part}`);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pin.length !== PIN_LENGTH) {
      setError(t("errors.PIN_FORMAT"));
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    // 네트워크가 끊기거나 서버 액션이 실패하면 기본 문구(다시 시도)
    const result = await redeemBenefitAction(slotId, benefitId, pin).catch(() => ({ kind: "failed", reason: "DEFAULT" }) as const);
    setPending(false);
    if (result.kind === "redeemed") {
      onConfirmed();
      return;
    }
    setPin("");
    switch (result.reason) {
      case "PIN_FORMAT":
      case "WRONG_PIN":
      case "PIN_NOT_SET":
      case "RATE_LIMITED":
        setError(t(`errors.${result.reason}`));
        break;
      case "AUTH_REQUIRED":
      case "ALREADY_REDEEMED_OR_INVALID":
      case "DEFAULT":
        setError(tErrors(result.reason));
        break;
    }
    inputRef.current?.focus();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="flex flex-col gap-3 border-t border-border pt-4"
      aria-labelledby={titleId}
      data-testid="redeem-pin-form"
    >
      <h2 id={titleId} className="text-label text-ink">
        {t("pinTitle")}
      </h2>
      <label htmlFor={inputId} className="flex flex-col text-body text-ink">
        <span>{t("pinLabel")}</span>
        {staffKo ? <span lang="ko">{staffKo.pinLabel}</span> : null}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        name="pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]*"
        maxLength={PIN_LENGTH}
        value={pin}
        disabled={pending}
        onChange={(event) => {
          setPin(event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH));
          if (error) setError(null);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        className="min-h-12 rounded-input border border-border-strong bg-surface px-3 text-center text-time tracking-widest tabular-nums text-ink"
        data-testid={inputId}
      />
      <p id={hintId} className="flex flex-col gap-1 text-caption text-muted-foreground">
        <span>{t("pinHint")}</span>
        {staffKo ? <span lang="ko">{staffKo.pinHint}</span> : null}
      </p>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" pending={pending}>
        {t("confirm")}
      </Button>
    </form>
  );
}
