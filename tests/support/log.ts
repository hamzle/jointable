import type { MockInstance } from "vitest";

/** console 스파이에 찍힌 구조화 로그(src/lib/log) 줄을 객체로 읽는다 */
export function logged(spy: MockInstance): Record<string, unknown>[] {
  return spy.mock.calls.flatMap(([line]) => {
    if (typeof line !== "string") return [];
    try {
      return [JSON.parse(line) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
}
