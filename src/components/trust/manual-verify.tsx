"use client";

import { Copy, Hourglass, Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { requestSocialVerification, submitSocialVerification } from "@/lib/rpc/user";
import { createClient } from "@/lib/supabase/client";
import type { TrustAccount } from "@/lib/trust/status";

/**
 * SNS 수동 인증(JT-502, D-12). 앱이 코드를 발급하고, 사용자는 소개란에 코드를 적은 뒤 "코드를 적었어요"를 누른다.
 * 운영자가 공개 프로필에서 코드를 확인해 승인한다(JT-806). 캡처는 받지 않는다.
 * 공개 프로필 주소가 없는 플랫폼(LINE 등)은 안내만 한다. 최종 판단은 RPC가 한다.
 * alternative: 같은 줄에 OAuth 인증(JT-503)이 있으면 코드 방식은 대안("Use a code instead")으로 보인다.
 */
export function ManualVerify({ account, alternative = false }: { account: TrustAccount; alternative?: boolean }) {
  const t = useTranslations("trust.social.verify");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const platform = useTranslations("social.platforms")(account.platform);
  const errorId = React.useId();
  const [issued, setIssued] = React.useState<Issued | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const manual = account.manual;
  if (account.verified) return null;

  if (manual.kind === "unavailable") {
    return (
      <p className="flex basis-full gap-2 text-caption text-muted-foreground" data-testid={`verify-unavailable-${account.platform}`}>
        <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
        {t("unavailable", { platform })}
      </p>
    );
  }

  const submitted = manual.kind === "open" && manual.submitted;
  // 유효한 코드가 이미 있으면 그대로 연다. 없으면 발급한다(서버는 유효한 코드가 있으면 같은 코드를 돌려준다)
  const start = async () => {
    setError(null);
    if (manual.kind === "open") {
      setIssued(manual);
      return;
    }
    const outcome = await requestSocialVerification(createClient(), { p_platform: account.platform });
    if (outcome.ok) {
      setIssued(outcome.data);
      return;
    }
    const message = rpcErrorMessage(outcome, locale);
    setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : t("loadError"));
  };

  return (
    <div className="flex basis-full flex-col gap-2" data-testid={`verify-${account.platform}`}>
      {manual.kind === "rejected" ? (
        <p className="text-caption text-ink" data-testid="verify-rejected">
          {t("rejected", { reason: t(`reasons.${manual.reason}`) })}
        </p>
      ) : null}
      {manual.kind === "expired" ? <p className="text-caption text-ink">{t("expired")}</p> : null}
      <div className="flex items-center gap-2">
        {submitted ? (
          <span
            className="inline-flex items-center gap-1 rounded-chip bg-ember-100 px-2.5 py-1 text-caption whitespace-nowrap text-ember-text"
            data-testid="verify-checking"
          >
            <Hourglass {...ICON_PROPS} className="size-4" />
            {t("checking")}
          </span>
        ) : null}
        <Button
          variant={submitted || alternative ? "quiet" : "secondary"}
          size="sm"
          aria-haspopup="dialog"
          aria-label={
            submitted
              ? t("viewCodeLabel", { platform })
              : alternative
                ? t("codeInsteadLabel", { platform })
                : t("buttonLabel", { platform })
          }
          aria-describedby={error ? errorId : undefined}
          onClick={start}
        >
          {submitted ? t("viewCode") : alternative ? t("codeInstead") : t("button")}
        </Button>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      ) : null}
      <VerifySheet account={account} platform={platform} issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

type Issued = { requestId: string; code: string; expiresAt: string; submitted: boolean };

function VerifySheet({
  account,
  platform,
  issued,
  onClose,
}: {
  account: TrustAccount;
  platform: string;
  issued: Issued | null;
  onClose: () => void;
}) {
  const t = useTranslations("trust.social.verify");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const toast = useToast();
  const id = React.useId();
  const [error, setError] = React.useState<string | null>(null);
  // 닫히는 동안에도 내용이 비지 않게 마지막 코드를 기억한다
  const [shown, setShown] = React.useState<Issued | null>(issued);
  if (issued && issued !== shown) {
    setShown(issued);
    setError(null);
  }

  const copy = async () => {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.code);
      toast.show({ message: t("copied") });
    } catch {
      toast.show({ tone: "error", message: t("copyFailed") });
    }
  };

  const submit = async () => {
    if (!shown) return;
    setError(null);
    const outcome = await submitSocialVerification(createClient(), { p_request_id: shown.requestId });
    if (!outcome.ok) {
      const message = rpcErrorMessage(outcome, locale);
      setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
      return;
    }
    toast.show({ message: t("submitted") });
    onClose();
    router.refresh();
  };

  const until = shown
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(shown.expiresAt))
    : "";

  return (
    <BottomSheet
      open={issued !== null}
      onOpenChange={(next) => (next ? null : onClose())}
      title={t("title", { platform })}
      footer={
        shown && !shown.submitted ? (
          <div className="flex flex-col gap-2">
            {error ? (
              <p id={`${id}-error`} role="alert" className="text-caption text-destructive">
                {error}
              </p>
            ) : null}
            <Button className="w-full" aria-describedby={error ? `${id}-error` : undefined} onClick={submit}>
              {t("submit")}
            </Button>
          </div>
        ) : undefined
      }
    >
      {shown ? (
        <div className="flex flex-col gap-4" data-testid="verify-sheet">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface-sunken p-4">
            <div className="flex min-w-0 flex-col">
              <span className="text-caption text-muted-foreground">{t("codeLabel")}</span>
              <span className="text-title-lg tracking-wider text-ink tabular-nums" data-testid="verify-code" translate="no">
                {shown.code}
              </span>
            </div>
            <Button variant="secondary" size="sm" offlineSafe onClick={copy}>
              <Copy {...ICON_PROPS} />
              {t("copy")}
            </Button>
          </div>
          {shown.submitted ? (
            <p className="text-body text-ink">{t("pending", { handle: account.handle })}</p>
          ) : (
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-body text-ink">
              <li>{t("step1", { platform, handle: account.handle })}</li>
              <li>{t("step2")}</li>
              <li>{t("step3")}</li>
            </ol>
          )}
          <p className="text-caption text-muted-foreground">{t("validUntil", { date: until })}</p>
          <p className="text-caption text-muted-foreground">{t("removeLater")}</p>
        </div>
      ) : null}
    </BottomSheet>
  );
}
