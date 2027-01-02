/**
 * 점포 주소(D-21 ④, JT-312). DB의 store_url_kind와 같은 규칙으로 먼저 거르고, 최종 판단은 save_store_host가 한다.
 * - https만, 사용자 정보·포트·IP·공백 거절, 500자 이내
 * - 단축 URL은 실제 목적지를 숨기므로 거절
 * - 구글 지도, 네이버 지도, 카카오맵은 종류를 구분하고 나머지 https 주소는 홈페이지
 */
export const STORE_URL_KINDS = ["google_maps", "naver_map", "kakao_map", "website"] as const;
export type StoreUrlKind = (typeof STORE_URL_KINDS)[number];

export const STORE_URL_MAX = 500;

const SHORTENERS = [
  "maps.app.goo.gl", "goo.gl", "bit.ly", "naver.me", "kko.to", "han.gl", "me2.do", "url.kr", "t.co", "tinyurl.com",
  "is.gd", "ow.ly", "cutt.ly", "rebrand.ly", "buly.kr", "vo.la", "shorturl.at", "t.ly", "s.id", "lnkd.in",
];
const GOOGLE = new Set(["google.com", "www.google.com", "google.co.kr", "www.google.co.kr"]);
const GOOGLE_MAPS = new Set(["maps.google.com", "maps.google.co.kr"]);
const NAVER_MAP = new Set(["map.naver.com", "m.map.naver.com", "place.naver.com", "m.place.naver.com", "pcmap.place.naver.com"]);
const KAKAO_MAP = new Set(["map.kakao.com", "m.map.kakao.com", "place.map.kakao.com"]);
const HOST_PATTERN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** 종류 또는 null(거절). 파서(URL)가 고치는 값(대소문자 외)에 기대지 않도록 원문을 직접 나눈다 */
export function storeUrlKind(raw: string): StoreUrlKind | null {
  if (raw.length > STORE_URL_MAX || /[\s\p{Cc}]/u.test(raw)) return null;
  const match = /^https:\/\/([^/?#]*)(.*)$/i.exec(raw);
  if (!match) return null;
  const host = match[1]!.toLowerCase();
  const rest = match[2]!;
  if (host === "" || /[@:]/.test(host) || !HOST_PATTERN.test(host)) return null;
  if (SHORTENERS.some((s) => host === s || host.endsWith(`.${s}`))) return null;
  if (GOOGLE.has(host)) return /^\/maps([/?#]|$)/.test(rest) ? "google_maps" : null;
  if (GOOGLE_MAPS.has(host)) return "google_maps";
  if (NAVER_MAP.has(host)) return "naver_map";
  if (KAKAO_MAP.has(host)) return "kakao_map";
  return "website";
}

/** 저장 형태: 앞뒤 공백을 떼고 호스트만 소문자(save_store_host와 같다) */
export function normalizeStoreUrl(raw: string): string {
  const trimmed = raw.trim();
  const match = /^https:\/\/([^/?#]*)(.*)$/i.exec(trimmed);
  return match ? `https://${match[1]!.toLowerCase()}${match[2]}` : trimmed;
}
