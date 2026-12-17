/**
 * 자리 상태 계산(05 6.1). 서버 컴포넌트(SlotCard)와 클라이언트(TableMeter)가 함께 쓰므로
 * "use client" 모듈 밖에 둔다.
 */
function clampInt(value: number, low: number, high: number) {
  return Math.min(Math.max(Math.trunc(Number.isFinite(value) ? value : 0), low), high);
}

/** 입력을 정리한다: max ≥ 1, 0 ≤ joined ≤ max, 1 ≤ min ≤ max */
export function meterState({ joined, min, max }: { joined: number; min: number; max: number }) {
  const safeMax = clampInt(max, 1, Number.MAX_SAFE_INTEGER);
  const safeJoined = clampInt(joined, 0, safeMax);
  const safeMin = clampInt(min, 1, safeMax);
  const needed = Math.max(safeMin - safeJoined, 0);
  return { joined: safeJoined, min: safeMin, max: safeMax, needed, left: safeMax - safeJoined, confirmed: needed === 0 };
}
