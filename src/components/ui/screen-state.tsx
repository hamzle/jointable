"use client";

import type * as React from "react";
import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "./button";
import { EmptyState } from "./empty-state";
import { Skeleton } from "./skeleton";

/**
 * 화면의 다섯 상태(04 2절): 로딩(스켈레톤), 정상, 빈 상태, 오류(재시도), 비로그인 대체 화면.
 * 화면마다 빈 상태와 비로그인 화면은 문구가 다르므로 직접 넘기고, 로딩·오류는 기본 모양을 쓴다.
 */
export type ScreenStatus = "loading" | "ready" | "empty" | "error" | "signedOut";

export function ScreenState({
  status,
  children,
  empty,
  signedOut,
  loading,
  errorMessage,
  onRetry,
}: {
  status: ScreenStatus;
  children: React.ReactNode;
  empty: React.ReactNode;
  signedOut: React.ReactNode;
  loading?: React.ReactNode;
  /** 번역된 오류 문구. 없으면 기본 오류 문구 */
  errorMessage?: string;
  onRetry?: () => void | Promise<unknown>;
}) {
  const t = useTranslations();

  switch (status) {
    case "loading":
      return (
        <div aria-busy="true" data-screen-state="loading">
          <span className="sr-only">{t("common.loading")}</span>
          {loading ?? <DefaultLoading />}
        </div>
      );
    case "empty":
      return <div data-screen-state="empty">{empty}</div>;
    case "signedOut":
      return <div data-screen-state="signedOut">{signedOut}</div>;
    case "error":
      return (
        <div data-screen-state="error">
          <EmptyState
            icon={CircleAlert}
            title={errorMessage ?? t("errors.rpc.DEFAULT")}
            action={
              onRetry ? (
                <Button variant="secondary" onClick={onRetry}>
                  {t("common.tryAgain")}
                </Button>
              ) : null
            }
          />
        </div>
      );
    case "ready":
      return <>{children}</>;
  }
}

function DefaultLoading() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-40 w-full rounded-card" />
      ))}
    </div>
  );
}
