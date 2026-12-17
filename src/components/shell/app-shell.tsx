"use client";

import type * as React from "react";

import { ToastProvider } from "@/components/ui/toast";
import { GlobalBanners } from "./global-banners";
import { OnlineStatusProvider } from "./online-status";
import { SignInPromptProvider } from "./sign-in-prompt";
import { TabBar } from "./tab-bar";

/**
 * 앱 셸 (05 4절): 가운데 448px 컬럼(max-w-md), 양옆은 --jt-bg. 상단 전역 배너, 하단 탭바.
 * 본문 아래쪽은 탭바 높이 + safe-area만큼 비운다.
 */
export function AppShell({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
  return (
    <OnlineStatusProvider>
      <ToastProvider>
        <SignInPromptProvider>
          <div data-slot="app-column" className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-bg">
            <GlobalBanners />
            {header}
            <div className="flex-1 pb-[calc(var(--jt-tabbar-height)+env(safe-area-inset-bottom))]">{children}</div>
            <TabBar />
          </div>
        </SignInPromptProvider>
      </ToastProvider>
    </OnlineStatusProvider>
  );
}
