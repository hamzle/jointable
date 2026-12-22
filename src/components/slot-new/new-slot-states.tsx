"use client";

import { CircleSlash, FileText, LogIn, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenState } from "@/components/ui/screen-state";
import { useRouter } from "@/lib/i18n/navigation";
import { saveIntent } from "@/lib/intent";

/** 비로그인: 로그인 시트(개설 의도 보존). 로그인 후 /slots/new로 돌아온다 */
export function NewSlotSignedOut() {
  const t = useTranslations("createSlot");
  const signIn = useSignInPrompt();
  return (
    <EmptyState
      icon={LogIn}
      title={t("signedOutTitle")}
      description={t("signedOutBody")}
      action={
        <Button offlineSafe onClick={() => signIn.open({ kind: "create" })}>
          {t("signIn")}
        </Button>
      }
    />
  );
}

/** 온보딩 전: 의도를 남기고 온보딩 시트를 연다. 마치면 /slots/new로 이어진다 */
export function NewSlotOnboarding() {
  const t = useTranslations("createSlot");
  const signIn = useSignInPrompt();
  return (
    <EmptyState
      icon={UserRound}
      title={t("onboardingTitle")}
      description={t("onboardingBody")}
      action={
        <Button
          offlineSafe
          onClick={() => {
            saveIntent({ kind: "create" });
            signIn.openOnboarding();
          }}
        >
          {t("finishProfile")}
        </Button>
      }
    />
  );
}

/** 바뀐 약관에 다시 동의해야 한다: 동의 시트를 연다. 마치면 화면을 새로 읽어 개설로 이어진다 */
export function NewSlotConsent() {
  const t = useTranslations("createSlot");
  const signIn = useSignInPrompt();
  return (
    <EmptyState
      icon={FileText}
      title={t("consentTitle")}
      description={t("consentBody")}
      action={
        <Button offlineSafe onClick={() => signIn.openConsent()}>
          {t("reviewTerms")}
        </Button>
      }
    />
  );
}

/** 지금은 개설·장소 요청을 할 수 없는 계정(정지, JT-803). 사유는 말하지 않는다(01 2.5) */
export function NewSlotRestricted() {
  const t = useTranslations("errors.accountRestricted");
  return <EmptyState icon={CircleSlash} title={t("title")} description={t("body")} />;
}

/** 진입 판단 조회 실패: 문구 + "Try again"(다시 조회) */
export function NewSlotError() {
  const t = useTranslations("createSlot");
  const router = useRouter();
  const [, startTransition] = React.useTransition();
  return (
    <ScreenState
      status="error"
      errorMessage={t("error")}
      empty={null}
      signedOut={null}
      onRetry={() =>
        new Promise<void>((resolve) => {
          startTransition(() => {
            router.refresh();
            resolve();
          });
        })
      }
    >
      {null}
    </ScreenState>
  );
}
