"use client";

import * as React from "react";

const noop = () => () => {};

/**
 * 하이드레이션이 끝났는지(JT-807). 운영자 폼은 data-hydrated로 표시하고, E2E가 입력 전에 기다린다
 * (하이드레이션 전에 누르면 폼이 브라우저 기본 제출로 같은 주소를 다시 연다). 서버 렌더에서는 false.
 */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(noop, () => true, () => false);
}
