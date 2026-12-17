"use client";

import * as React from "react";

/**
 * 온라인 여부 (04 2절: 오프라인이면 배너와 쓰기 버튼 비활성).
 * Provider 밖(테스트, 갤러리)에서는 항상 온라인으로 본다.
 */
export const OFFLINE_REASON_ID = "jt-offline-reason";

const OnlineContext = React.createContext(true);

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function OnlineStatusProvider({ children }: { children: React.ReactNode }) {
  // 서버 렌더와 첫 하이드레이션은 온라인으로 그린다
  const online = React.useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return <OnlineContext.Provider value={online}>{children}</OnlineContext.Provider>;
}

export function useOnline(): boolean {
  return React.useContext(OnlineContext);
}
