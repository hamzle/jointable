"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { hasSessionCookie, useAuthStatus } from "@/components/shell/auth-status";
import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

/**
 * 피드의 "Host a table"(04 S2, 0절: 개설은 탭이 아니라 피드 버튼에서 시작).
 * 비로그인이면 로그인 시트를 열고 개설 의도를 보존한다. 호스트 인증 게이트는 /slots/new가 판단한다(JT-301).
 */
export function HostTableButton({ className }: { className?: string }) {
  const t = useTranslations("feed.list");
  const auth = useAuthStatus();
  const signIn = useSignInPrompt();
  const router = useRouter();

  return (
    <Button
      className={cn("shadow-toast", className)}
      onClick={() => {
        const signedOut = auth === "signedOut" || (auth === "loading" && !hasSessionCookie());
        if (signedOut) signIn.open({ kind: "create" });
        else router.push("/slots/new");
      }}
    >
      <Plus {...ICON_PROPS} />
      {t("hostTable")}
    </Button>
  );
}
