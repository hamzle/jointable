"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useToast } from "@/components/ui/toast";
import { resumeIntentAction } from "@/lib/auth/actions";
import type { ResumeResult } from "@/lib/auth/resume";
import { useRouter } from "@/lib/i18n/navigation";
import { PROTECTED_TAB_PATHS } from "@/lib/intent";

/** onboarding: 호출한 쪽이 온보딩을 연다. navigated: 이미 다른 화면으로 옮겼다. */
export type ResumeNext = "onboarding" | "navigated" | "done";

type Href = (typeof PROTECTED_TAB_PATHS)[number] | "/slots/new";

/**
 * 의도 실행 결과를 화면에 반영한다: 이동, 성공 토스트, 실패 사유 토스트.
 */
export function useResumeIntent() {
  const t = useTranslations("signIn");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();

  const apply = React.useCallback(
    (result: ResumeResult): ResumeNext => {
      switch (result.kind) {
        case "onboarding":
          return "onboarding";
        case "navigate":
          router.push(result.to as Href);
          return "navigated";
        case "joined":
          toast.show({ message: t("joined", { group: result.group }) });
          return "done";
        case "joinFailed": {
          const { message } = result;
          // 교체·인증 안내 같은 행동 코드는 해당 화면(JT-206·209·301)이 생기기 전까지 기본 문구
          toast.show({
            tone: "error",
            message:
              message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"),
          });
          return "done";
        }
        case "signedOut":
          toast.show({ tone: "error", message: t("errors.generic") });
          return "done";
        case "none":
          return "done";
      }
    },
    [router, t, tErrors, toast],
  );

  const resume = React.useCallback(async () => apply(await resumeIntentAction()), [apply]);
  return resume;
}
