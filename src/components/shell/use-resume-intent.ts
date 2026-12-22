"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useToast } from "@/components/ui/toast";
import { resumeIntentAction } from "@/lib/auth/actions";
import type { ResumeResult } from "@/lib/auth/resume";
import { useRouter } from "@/lib/i18n/navigation";
import { PROTECTED_TAB_PATHS } from "@/lib/intent";
import { requestJoin } from "@/lib/slot/join-requests";

/** onboarding·consent: 호출한 쪽이 온보딩·다시 동의를 연다. navigated: 이미 다른 화면으로 옮겼다. */
export type ResumeNext = "onboarding" | "consent" | "navigated" | "done";

type Href = (typeof PROTECTED_TAB_PATHS)[number] | "/slots/new";

/**
 * 의도 실행 결과를 화면에 반영한다: 이동, 참여 흐름으로 넘기기, 실패 토스트.
 */
export function useResumeIntent() {
  const t = useTranslations("signIn");
  const toast = useToast();
  const router = useRouter();

  const apply = React.useCallback(
    (result: ResumeResult): ResumeNext => {
      switch (result.kind) {
        case "onboarding":
          return "onboarding";
        case "consent":
          return "consent";
        case "navigate":
          router.push(result.to as Href);
          return "navigated";
        case "join":
          // 참여 흐름(첫 참여 안내, 결과 문구, 교체 대화상자)이 이어서 한다
          requestJoin(result.slotId);
          return "done";
        case "signedOut":
          toast.show({ tone: "error", message: t("errors.generic") });
          return "done";
        case "none":
          return "done";
      }
    },
    [router, t, toast],
  );

  const resume = React.useCallback(
    async () => apply(await resumeIntentAction()),
    [apply],
  );
  return resume;
}
