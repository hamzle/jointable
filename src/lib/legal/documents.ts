/**
 * 약관·처리방침의 절 순서. 본문은 messages의 legal.<doc>.sections.<key>(title, body)에 있다.
 * 법무 본문이 오면 문구 파일과 이 목록만 바꾼다(tests/legal.test.ts가 목록과 문구 키가 같은지 확인).
 */
export const LEGAL_SECTIONS = {
  terms: ["about", "eligibility", "hosts", "verification", "safety", "conduct", "cancellations", "benefits", "liability", "changes", "contact"],
  privacy: ["collect", "show", "use", "identity", "sharing", "retention", "rights", "changes", "contact"],
} as const;

export type LegalDoc = keyof typeof LEGAL_SECTIONS;

