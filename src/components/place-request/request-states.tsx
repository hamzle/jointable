"use client";

import { Ban } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ScreenState } from "@/components/ui/screen-state";
import { Link, useRouter } from "@/lib/i18n/navigation";

/**
 * 비제휴 장소 요청을 받지 않는 카테고리(allow_non_partner_venue=false), 꺼진 카테고리, 카테고리를 정할 수 없을 때.
 * 문구는 errors.rpc.NON_PARTNER_NOT_ALLOWED(서버가 거절한 경우 그 코드의 문구)
 */
export function RequestNotAllowed({ message }: { message?: string }) {
  const t = useTranslations("requestPlace");
  const tErrors = useTranslations("errors");
  return (
    <div data-testid="request-not-allowed">
      <EmptyState
        icon={Ban}
        title={t("notAllowedTitle")}
        description={message ?? tErrors("rpc.NON_PARTNER_NOT_ALLOWED")}
        action={
          <Button asChild variant="secondary">
            <Link href="/slots/new">{t("back")}</Link>
          </Button>
        }
      />
    </div>
  );
}

/** 진입 판단 조회 실패: 문구 + "Try again"(다시 조회) */
export function RequestError() {
  const t = useTranslations("requestPlace");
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
