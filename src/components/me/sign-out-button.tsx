"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useRouter } from "@/lib/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * 로그아웃(JT-505). 브라우저 클라이언트로 세션을 끝내 쿠키를 지우고(탭바 등 로그인 표시도 함께 바뀐다)
 * 테이블 목록으로 돌아간다. 실패하면 안내 문구를 보인다.
 */
export function SignOutButton() {
  const t = useTranslations("me");
  const router = useRouter();
  const [failed, setFailed] = React.useState(false);

  async function signOut() {
    setFailed(false);
    try {
      const { error } = await createClient().auth.signOut();
      if (error) {
        setFailed(true);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="quiet" className="self-center" onClick={signOut}>
        {t("signOut")}
      </Button>
      {failed ? (
        <p role="alert" className="text-center text-caption text-destructive">
          {t("signOutError")}
        </p>
      ) : null}
    </div>
  );
}
