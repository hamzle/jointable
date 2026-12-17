"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { ScreenState } from "@/components/ui/screen-state";
import { useRouter } from "@/lib/i18n/navigation";

/** 상세 조회 오류: "We couldn't load this table." + "Try again" */
export function DetailError() {
  const t = useTranslations("slotDetail");
  const router = useRouter();
  const [, startTransition] = React.useTransition();
  return (
    <ScreenState
      status="error"
      errorMessage={t("error", { group: "dining" })}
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
