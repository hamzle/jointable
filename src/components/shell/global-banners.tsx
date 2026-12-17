"use client";

import * as React from "react";
import { ExternalLink, WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { detectInAppBrowser, externalBrowserUrl } from "@/lib/browser/in-app";
import { OFFLINE_REASON_ID, useOnline } from "./online-status";

const noopSubscribe = () => () => {};

/** 상단 전역 배너: 오프라인, 인앱 브라우저 (04 2절, 05 6.7 InAppBrowserBanner) */
export function GlobalBanners() {
  return (
    <div className="sticky top-0 z-30">
      <OfflineBanner />
      <InAppBrowserBanner />
    </div>
  );
}

function OfflineBanner() {
  const t = useTranslations("common");
  const online = useOnline();
  return (
    // 알림 영역은 항상 두고 내용만 바꾼다(스크린리더가 변화를 읽도록)
    <div role="status" aria-live="polite">
      {online ? null : (
        <div className="flex items-start gap-3 bg-ink px-4 py-3 text-surface">
          <WifiOff {...ICON_PROPS} className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="text-label">{t("offline")}</p>
            <p id={OFFLINE_REASON_ID} className="text-body-sm">
              {t("offlineReason")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function InAppBrowserBanner() {
  const t = useTranslations("inAppBrowser");
  const toast = useToast();
  // 서버 렌더에서는 알 수 없으므로 브라우저에서만 판단한다
  const userAgent = React.useSyncExternalStore(noopSubscribe, () => navigator.userAgent, () => "");
  const app = detectInAppBrowser(userAgent);
  if (!app) return null;

  const open = async () => {
    const href = window.location.href;
    const target = externalBrowserUrl(app, href, userAgent);
    if (target) {
      window.location.href = target;
      return;
    }
    try {
      await navigator.clipboard.writeText(href);
      toast.show({ message: t("copied") });
    } catch {
      toast.show({ message: t("manual"), tone: "error" });
    }
  };

  return (
    <div data-in-app-browser={app} className="flex items-center gap-3 bg-ember-100 py-2 pr-2 pl-4 text-ink">
      <ExternalLink {...ICON_PROPS} className="size-5 shrink-0" />
      <p className="min-w-0 flex-1 text-body-sm">{t("message")}</p>
      <Button size="sm" variant="secondary" offlineSafe onClick={open}>
        {t("open")}
      </Button>
    </div>
  );
}
