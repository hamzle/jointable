"use client";

import { LogIn, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenState } from "@/components/ui/screen-state";
import { useRouter } from "@/lib/i18n/navigation";
import { clearIntent, readIntent, saveIntent } from "@/lib/intent";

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

/**
 * 1단계(04 S4). 카테고리 선택은 JT-302에서 채운다.
 * 게이트를 거쳐 보존한 개설 의도는 여기까지 왔으면 이룬 것이므로 지운다.
 */
export function NewSlotStepOne() {
  const t = useTranslations("createSlot");
  React.useEffect(() => {
    if (readIntent()?.kind === "create") clearIntent();
  }, []);
  return (
    <section aria-labelledby="create-step-title" className="flex flex-col gap-1" data-testid="create-step-1">
      <p className="text-label text-muted-foreground">{t("step", { n: 1, total: 5 })}</p>
      <h1 id="create-step-title" className="text-title text-ink">
        {t("step1Title")}
      </h1>
    </section>
  );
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
