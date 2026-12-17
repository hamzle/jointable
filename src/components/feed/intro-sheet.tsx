"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";

/** 첫 방문 소개 시트(04 S0). 한 번 닫으면 이 기기에서는 다시 띄우지 않는다. */
export const INTRO_SEEN_KEY = "jt_intro_seen";
const CHANGE_EVENT = "jt:intro-seen";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    // 저장소를 쓸 수 없으면 매번 띄우지 않도록 본 것으로 친다
    return true;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    // 무시
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function IntroSheet() {
  const t = useTranslations("feed.intro");
  // 서버 렌더에서는 띄우지 않는다(본 것으로 친다)
  const seen = React.useSyncExternalStore(subscribe, readSeen, () => true);

  return (
    <BottomSheet
      open={!seen}
      onOpenChange={(open) => {
        if (!open) markSeen();
      }}
      title={t("title")}
      description={t("body")}
      footer={
        <Button offlineSafe className="w-full" onClick={markSeen}>
          {t("browse")}
        </Button>
      }
    />
  );
}
