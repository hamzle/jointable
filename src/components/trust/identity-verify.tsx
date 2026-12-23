"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { startIdentityAction } from "@/lib/identity/actions";
import type { StartIdentityResult } from "@/lib/identity/flow";

type FailedKey = Extract<StartIdentityResult, { kind: "failed" }>["key"];

const ERROR_KEY: Record<FailedKey, "signIn" | "rateLimited" | "suspended" | "default"> = {
  AUTH_REQUIRED: "signIn",
  RATE_LIMITED: "rateLimited",
  ACCOUNT_SUSPENDED: "suspended",
  NOT_CONFIGURED: "default",
  DEFAULT: "default",
};

/**
 * 신분증 인증 시작(JT-504, D-5). 서버가 Veriff 세션을 만들면 그 화면으로 이동한다(전체 페이지 이동).
 * 끝나면 Veriff가 /me/trust?identity=submitted로 돌려보내고, 결과는 웹훅으로 서버가 기록한다.
 */
export function IdentityVerify({ retry }: { retry: boolean }) {
  const t = useTranslations("trust.identity");
  const errorId = React.useId();
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const start = () =>
    startTransition(async () => {
      setError(null);
      const result = await startIdentityAction();
      if (result.kind === "redirect") {
        window.location.assign(result.url);
        return;
      }
      setError(t(`errors.${ERROR_KEY[result.key]}`));
    });

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        className="w-full"
        disabled={pending}
        aria-describedby={error ? errorId : undefined}
        onClick={start}
        data-testid="identity-verify"
      >
        {pending ? t("starting") : retry ? t("tryAgain") : t("verify")}
      </Button>
      {error ? (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
