// 호스트 신뢰 배지 종류(JT-310, JT-312b). 서버 컴포넌트에서도 부르므로 클라이언트 모듈(TrustBadge)과 나눈다
export type TrustKind = "account" | "id" | "store" | "unverified";

/** 호스트 배지 목록: 인증 배지들, 없으면 "계정 미확인" */
export function hostTrustKinds(host: { snsVerified?: boolean; idVerified?: boolean; storePartner?: boolean }): TrustKind[] {
  const kinds: TrustKind[] = [];
  if (host.storePartner) kinds.push("store");
  if (host.snsVerified) kinds.push("account");
  if (host.idVerified) kinds.push("id");
  return kinds.length ? kinds : ["unverified"];
}
