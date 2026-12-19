"use client";

import { LogIn } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenState } from "@/components/ui/screen-state";
import { useRouter } from "@/lib/i18n/navigation";

/** 비로그인: 로그인 시트. 로그인 후 /me/blocks로 돌아온다 */
export function BlockedSignedOut() {
  const t = useTranslations("blocks");
  const signIn = useSignInPrompt();
  return (
    <EmptyState
      icon={LogIn}
      title={t("signedOutTitle")}
      description={t("signedOutBody")}
      action={
        <Button offlineSafe onClick={() => signIn.open({ kind: "navigate", to: "/me/blocks" })}>
          {t("signIn")}
        </Button>
      }
    />
  );
}

/** 조회 실패: 기본 오류 모양 + "Try again"(다시 조회) */
export function BlockedError() {
  const t = useTranslations("blocks");
  const router = useRouter();
  const [, startTransition] = React.useTransition();
  return (
    <ScreenState
      status="error"
      empty={null}
      signedOut={null}
      errorMessage={t("error")}
      onRetry={() => startTransition(() => router.refresh())}
    >
      {null}
    </ScreenState>
  );
}
