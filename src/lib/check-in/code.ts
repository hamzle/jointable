// 호스트 체크인 코드 표시 도우미(브라우저·서버 공용, 비밀 없음).

/**
 * 코드 유효 시간. issue_checkin_code가 `NOW() + INTERVAL '10 minutes'`로 정하며 RPC는 만료 시각을 돌려주지 않는다.
 * 화면 카운트다운용 값이고, 만료 판단은 서버(check_in_with_code)가 한다. SQL과 같은지 tests/check-in-code.test.ts가 확인한다.
 */
export const CHECKIN_CODE_TTL_MS = 10 * 60_000;

/** 남은 초(0 이상, 올림) */
export function secondsLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

/** 9:05 같은 분:초 */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
