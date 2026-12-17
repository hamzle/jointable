"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { ScreenState } from "@/components/ui/screen-state";
import { useRouter } from "@/lib/i18n/navigation";

/** 피드 조회 오류(04 S2): "We couldn't load tables." + "Try again"(서버 컴포넌트를 다시 렌더). */
export function FeedError() {
  const t = useTranslations("feed.list");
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
