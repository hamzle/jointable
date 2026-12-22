"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import * as React from "react";

import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { useSignInPrompt } from "./sign-in-prompt";
import { useResumeIntent } from "./use-resume-intent";

export function AuthContinue() {
  const t = useTranslations("signIn");
  const searchParams = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const signIn = useSignInPrompt();
  const resume = useResumeIntent();
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (searchParams.has("error")) {
      toast.show({ tone: "error", message: t("errors.generic") });
      router.replace("/");
      return;
    }
    // 이동 의도가 있으면 resume이 push한다. 그 밖에는 피드로 간다.
    void resume().then((next) => {
      if (next === "navigated") return;
      router.replace("/");
      if (next === "onboarding") signIn.openOnboarding();
      else if (next === "consent") signIn.openConsent();
    });
  }, [resume, router, searchParams, signIn, t, toast]);

  return (
    <p role="status" className="text-body text-muted-foreground">
      {t("continuing")}
    </p>
  );
}
