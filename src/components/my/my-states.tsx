"use client";

import { CalendarDays, LogIn } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenState } from "@/components/ui/screen-state";
import { Link, useRouter } from "@/lib/i18n/navigation";

/** 비로그인: 로그인 시트. 로그인 후 /my로 돌아온다 */
export function MySignedOut() {
  const t = useTranslations("my");
  const signIn = useSignInPrompt();
  return (
    <EmptyState
      icon={LogIn}
      title={t("signedOutTitle")}
      description={t("signedOutBody")}
      action={
        <Button offlineSafe onClick={() => signIn.open({ kind: "navigate", to: "/my" })}>
          {t("signIn")}
        </Button>
      }
    />
  );
}

/** 일정이 하나도 없을 때 */
export function MyEmpty() {
  const t = useTranslations("my");
  return (
    <EmptyState
      icon={CalendarDays}
      title={t("emptyTitle")}
      description={t("emptyBody")}
      action={
        <Button asChild variant="secondary">
          <Link href="/">{t("findTable")}</Link>
        </Button>
      }
    />
  );
}

/** 조회 실패: 기본 오류 모양 + "Try again"(다시 조회) */
export function MyError() {
  const t = useTranslations("my");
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
