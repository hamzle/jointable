"use client";

/**
 * 로그인·온보딩 뒤 재개된 참여 요청을 참여 흐름(JoinFlowProvider)에 넘기는 작은 저장소.
 * 로그인 시트는 참여 흐름보다 바깥에 있어 컨텍스트로 부를 수 없으므로, 요청을 여기에 두고 흐름이 가져간다.
 */
type Listener = () => void;

let pending: string | null = null;
const listeners = new Set<Listener>();

export function requestJoin(slotId: string): void {
  pending = slotId;
  for (const listener of listeners) listener();
}

/** 대기 중인 요청을 꺼낸다(한 번만 처리되도록 비운다) */
export function takeJoinRequest(): string | null {
  const slotId = pending;
  pending = null;
  return slotId;
}

export function subscribeJoinRequests(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
