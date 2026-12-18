import "server-only";
// 체크인 QR 페이로드: `v1.<venue_id>.<서명>` (CLAUDE.md 9절, docx 5장 Step 5)
// - 서명 = base64url(HMAC-SHA256(venue_secrets.qr_secret, "jointable:venue-qr:v1:<venue_id>"))
// - 버전 필드는 키 교체·형식 변경 대비. 모르는 버전은 거부한다.
// - 이 모듈은 비밀키를 다루므로 서버에서만 쓴다. 클라이언트 번들 포함 여부는 scripts/check-client-bundle.mjs가
//   서명 입력의 접두사(QR_SIGNING_CONTEXT)로 검사한다.
import { createHmac, timingSafeEqual } from "node:crypto";

export const QR_VERSION = "v1";
export const QR_SIGNING_CONTEXT = "jointable:venue-qr";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// SHA-256 32바이트 → 패딩 없는 base64url 43자
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;
// 페이로드 전체 길이 상한: 큰 입력을 정규식에 넘기기 전에 자른다.
const MAX_PAYLOAD_LENGTH = 128;

export type ParsedVenuePayload = { version: typeof QR_VERSION; venueId: string; signature: string };

function sign(venueId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${QR_SIGNING_CONTEXT}:${QR_VERSION}:${venueId}`)
    .digest("base64url");
}

export function signVenuePayload(venueId: string, secret: string): string {
  const id = venueId.toLowerCase();
  if (!UUID.test(id)) throw new Error("venueId must be a UUID");
  if (secret.length === 0) throw new Error("secret must not be empty");
  return `${QR_VERSION}.${id}.${sign(id, secret)}`;
}

/** 형식만 확인한다(서명은 확인하지 않음). 형식이 틀리면 null. */
export function parseVenuePayload(payload: string): ParsedVenuePayload | null {
  if (typeof payload !== "string" || payload.length > MAX_PAYLOAD_LENGTH) return null;
  const parts = payload.trim().split(".");
  if (parts.length !== 3) return null;
  const [version, venueId, signature] = parts;
  if (version !== QR_VERSION || !UUID.test(venueId) || !SIGNATURE.test(signature)) return null;
  return { version, venueId, signature };
}

/** 이미 읽어 온 비밀키로 서명을 확인한다. 상수 시간 비교. */
export function signatureMatches(parsed: ParsedVenuePayload, secret: string): boolean {
  if (secret.length === 0) return false;
  // base64url 문자열 그대로 비교한다. 바이트로 풀어 비교하면 마지막 글자의 버려지는 비트 때문에
  // 한 글자 바꾼 서명이 같은 바이트로 풀릴 수 있다.
  const expected = Buffer.from(sign(parsed.venueId, secret), "utf8");
  const given = Buffer.from(parsed.signature, "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export type VenueSecretLookup = (venueId: string) => Promise<string | null>;
export type VenueQrResult = { ok: true; venueId: string } | { ok: false };

/** 페이로드를 검증해 장소 ID를 돌려준다. 실패 사유는 구분하지 않는다(추측 방지). */
export async function verifyVenuePayload(payload: string, lookupSecret: VenueSecretLookup): Promise<VenueQrResult> {
  const parsed = parseVenuePayload(payload);
  if (!parsed) return { ok: false };
  const secret = await lookupSecret(parsed.venueId);
  if (!secret || !signatureMatches(parsed, secret)) return { ok: false };
  return { ok: true, venueId: parsed.venueId };
}
