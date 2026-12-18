import type { RpcOutcome } from "@/lib/rpc/result";

/**
 * create_slot·request_venue_slot이 HOST_VERIFICATION_REQUIRED를 돌려주면 문구 대신 호스트 인증 게이트를 연다
 * (04 4절 표, 04 S4). 사전 판단(loadHostAccess)과 같은 화면을 쓴다.
 */
export const HOST_GATE_CODE = "HOST_VERIFICATION_REQUIRED";

export function opensHostGate(outcome: RpcOutcome<unknown>): boolean {
  return !outcome.ok && outcome.kind === "business" && outcome.code === HOST_GATE_CODE;
}
