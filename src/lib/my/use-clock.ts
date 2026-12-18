"use client";

import * as React from "react";

/**
 * 화면용 현재 시각. 서버가 그린 시각(initial)으로 시작해 하이드레이션이 어긋나지 않게 하고,
 * 곧바로 기기 시각으로 맞춘 뒤 다음 분이나 다음 경계(boundary: 체크인 창 열림 등) 중 이른 때에 다시 계산한다.
 * 그래서 새로고침 없이 버튼과 남은 시간이 바뀐다.
 */
export function useClock(initial: string, boundary: (now: Date) => number | null): Date {
  const [now, setNow] = React.useState(() => new Date(initial));
  const synced = React.useRef(false);
  const nextBoundary = React.useEffectEvent(boundary);
  React.useEffect(() => {
    const nextMinute = (Math.floor(Date.now() / 60_000) + 1) * 60_000;
    const at = Math.min(nextBoundary(now) ?? Number.POSITIVE_INFINITY, nextMinute);
    const delay = synced.current ? Math.max(0, at - Date.now()) : 0;
    const id = window.setTimeout(() => {
      synced.current = true;
      setNow(new Date());
    }, delay);
    return () => window.clearTimeout(id);
  }, [now]);
  return now;
}
