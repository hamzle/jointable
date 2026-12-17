"use client";

import * as React from "react";

import { JoinFlowProvider } from "@/components/slot/join-flow";
import { ToastProvider } from "@/components/ui/toast";
import { GlobalBanners } from "./global-banners";
import { OnlineStatusProvider } from "./online-status";
import { SignInPromptProvider } from "./sign-in-prompt";
import { TabBar } from "./tab-bar";

/**
 * 앱 셸 (05 4절): 가운데 448px 컬럼(max-w-md), 양옆은 --jt-bg. 상단 전역 배너, 하단 탭바.
 * 본문 아래쪽은 탭바 높이 + safe-area만큼 비운다.
 */
const noop = () => () => {};

export function AppShell({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
  // 하이드레이션이 끝났는지 표시한다(E2E가 탭 클릭 전에 기다린다). 서버 렌더에서는 false.
  const hydrated = React.useSyncExternalStore(noop, () => true, () => false);
  return (
    <OnlineStatusProvider>
      <ToastProvider>
        <SignInPromptProvider>
          <JoinFlowProvider>
            <div data-slot="app-column" data-hydrated={hydrated || undefined} className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-bg">
              <GlobalBanners />
              {header}
              <div className="flex-1 pb-[calc(var(--jt-tabbar-height)+env(safe-area-inset-bottom))]">{children}</div>
              <TabBar />
            </div>
          </JoinFlowProvider>
        </SignInPromptProvider>
      </ToastProvider>
    </OnlineStatusProvider>
  );
}
