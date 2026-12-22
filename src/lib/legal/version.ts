/**
 * 현재 약관·개인정보 처리방침 버전. DB의 legal_version()과 같아야 한다(tests/legal.test.ts가 마지막 정의와 비교).
 * 버전을 올릴 때: 새 마이그레이션에서 legal_version()을 바꾸고, 이 값과 messages의 legal.* 본문을 함께 바꾼다.
 * 그러면 이전 버전에 동의한 사용자는 다음 합류·개설·장소 요청 전에 다시 동의한다.
 */
export const LEGAL_VERSION = "2026-12-draft";

/**
 * 다시 동의가 필요한지(화면 표시용). 서버의 legal_consent_outdated와 같은 규칙:
 * 온보딩을 마쳤고 정지되지 않았는데 동의한 버전이 현재와 다르다(기록이 없어도 다르다).
 * 최종 판단은 RPC(join_slot·create_slot·request_venue_slot의 TERMS_UPDATED)가 한다.
 */
export function needsLegalConsent(profile: { is_onboarded: boolean; is_suspended?: boolean; legal_version: string | null }): boolean {
  return profile.is_onboarded && !profile.is_suspended && profile.legal_version !== LEGAL_VERSION;
}
