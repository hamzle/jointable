"use client";

import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { acceptLegal } from "@/lib/rpc/user";
import { createClient } from "@/lib/supabase/client";
import { LegalReader } from "./legal-reader";

/**
 * 바뀐 약관·처리방침에 다시 동의한다(로그인 시트의 consent 단계). 두 항목을 모두 체크해야 보낸다.
 * 최종 확인과 기록(버전, 시각)은 accept_legal이 한다. 마치면 onDone(보존한 의도를 이어서 실행).
 */
export function ConsentForm({ onDone }: { onDone: () => void | Promise<void> }) {
  const t = useTranslations("consent");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [terms, setTerms] = React.useState(false);
  const [privacy, setPrivacy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const sending = React.useRef(false);
  const reasonId = React.useId();
  const errorId = React.useId();
  const missing = !(terms && privacy);

  async function submit() {
    if (missing || sending.current) return;
    sending.current = true;
    try {
      const outcome = await acceptLegal(createClient(), { p_accept_terms: terms, p_accept_privacy: privacy });
      if (outcome.ok) {
        setError(null);
        await onDone();
        return;
      }
      const message = rpcErrorMessage(outcome, locale);
      setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
    } finally {
      sending.current = false;
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(event) => event.preventDefault()} data-testid="consent-form">
      <p className="text-body text-muted-foreground">{t("intro")}</p>
      <div className="flex flex-col gap-1">
        {(
          [
            ["terms", terms, setTerms],
            ["privacy", privacy, setPrivacy],
          ] as const
        ).map(([key, checked, set]) => (
          <div key={key} className="flex flex-col">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => set(event.target.checked)}
                className="size-5 shrink-0 accent-(--jt-soju-700)"
              />
              {t(key)}
            </label>
            <LegalReader doc={key} />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {missing ? (
          <p id={reasonId} className="text-caption text-muted-foreground">
            {t("reason")}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="text-caption text-destructive">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          aria-disabled={missing || undefined}
          aria-describedby={missing ? reasonId : error ? errorId : undefined}
          className="w-full"
          onClick={submit}
        >
          {t("accept")}
        </Button>
      </div>
    </form>
  );
}
