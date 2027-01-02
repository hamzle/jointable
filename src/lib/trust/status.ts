import { canVerifyManually, isSocialPlatform } from "@/lib/social/url";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/social/schema";
import { STORE_TYPES, type StoreType } from "@/lib/store/schema";
import { STORE_URL_KINDS, type StoreUrlKind } from "@/lib/store/url";

/**
 * 신뢰 인증 화면(04 S6, JT-501)의 내 인증 상태.
 * 호스트 자격(D-21, JT-310·312): SNS 연결(미인증 포함), 본인 인증, 점포 호스트 중 하나. 최종 판단은 create_slot(can_host)이 한다.
 * 확인 배지: 인증된 SNS(verified_oauth/verified_manual) 또는 본인 인증. 없으면 게스트에게 "계정 미확인"으로 보인다.
 * 본인 인증은 신분증(Veriff, JT-504). 휴대폰은 MVP에서 뺐지만(D-5) 예전 행이 있으면 그대로 센다.
 *
 * 수동 인증(JT-502, D-12): 계정마다 가장 최근 요청의 상태. 계정 ID가 요청 때와 다르면 그 요청은 보지 않는다.
 * 코드는 발급 후 7일 유효하고, 지나면 만료(expired)로 보여 주고 새 코드를 받게 한다.
 */
export const VERIFICATION_REJECT_REASONS = ["code_not_found", "account_not_found", "private_account", "other"] as const;
export type VerificationRejectReason = (typeof VERIFICATION_REJECT_REASONS)[number];

export type ManualVerification =
  /** 이 플랫폼은 운영자가 프로필을 열 수 없어 수동 인증이 없다(LINE, KakaoTalk, WeChat) */
  | { kind: "unavailable" }
  /** 요청한 적이 없거나 끝난 요청뿐(취소 등) */
  | { kind: "none" }
  /** 코드 발급됨(submitted=false) 또는 확인 요청함(submitted=true) */
  | { kind: "open"; requestId: string; code: string; expiresAt: string; submitted: boolean }
  | { kind: "rejected"; reason: VerificationRejectReason }
  | { kind: "expired" };

export type TrustAccount = { platform: SocialPlatform; handle: string; verified: boolean; manual: ManualVerification };

/**
 * 신분증 인증(JT-504, D-5 Veriff)의 가장 최근 시도. 인증되면 none.
 * checking: 사람 검토 중(review), retry: 다시 찍어 달라는 요청, declined: 거절, none: 시도 없음·진행 중·만료·중단
 */
export type IdCheck = "none" | "checking" | "retry" | "declined";
/** 점포 호스트(D-21a, JT-312). 점포 장소(venues.source='store')의 값과 점포 주소 */
export type TrustStore = {
  name: string;
  storeType: StoreType;
  areaCode: string;
  address: string;
  url: string;
  urlKind: StoreUrlKind;
  /** 운영자가 연결한 제휴 장소(JT-312b, D-21i). 연결되면 "제휴 점포" 배지 */
  partner: { nameKo: string; nameEn: string | null } | null;
};
export type TrustSummary = {
  accounts: TrustAccount[];
  phone: boolean;
  idDocument: boolean;
  idCheck: IdCheck;
  store: TrustStore | null;
};

export type StoreRow = {
  store_url: string;
  url_kind: string;
  venues: { name_ko: string; venue_type: string; area_code: string; address: string } | null;
  partner?: { name_ko: string; name_en: string | null } | null;
};

/** 알 수 없는 값(새 유형 등)이면 점포를 보이지 않는다 */
export function toTrustStore(row: StoreRow | null): TrustStore | null {
  if (!row?.venues) return null;
  const { venue_type: storeType } = row.venues;
  if (!(STORE_TYPES as readonly string[]).includes(storeType)) return null;
  if (!(STORE_URL_KINDS as readonly string[]).includes(row.url_kind)) return null;
  return {
    name: row.venues.name_ko,
    storeType: storeType as StoreType,
    areaCode: row.venues.area_code,
    address: row.venues.address,
    url: row.store_url,
    urlKind: row.url_kind as StoreUrlKind,
    partner: row.partner ? { nameKo: row.partner.name_ko, nameEn: row.partner.name_en } : null,
  };
}

export type SocialLinkRow = { platform: string; handle: string; verification: string };
export type IdentityRow = { method: string };
export type VerificationRequestRow = {
  id: string;
  platform: string;
  handle: string;
  code: string;
  status: string;
  expires_at: string;
  reject_reason: string | null;
  created_at: string;
};

const VERIFIED: ReadonlySet<string> = new Set(["verified_oauth", "verified_manual"]);

function isRejectReason(value: string | null): value is VerificationRejectReason {
  return value !== null && (VERIFICATION_REJECT_REASONS as readonly string[]).includes(value);
}

function manualState(
  platform: SocialPlatform,
  handle: string,
  requests: readonly VerificationRequestRow[],
  now: Date,
): ManualVerification {
  if (!canVerifyManually(platform)) return { kind: "unavailable" };
  const latest = requests
    .filter((r) => r.platform === platform && r.handle === handle)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!latest) return { kind: "none" };
  if (latest.status === "issued" || latest.status === "pending") {
    if (Date.parse(latest.expires_at) <= now.getTime()) return { kind: "expired" };
    return { kind: "open", requestId: latest.id, code: latest.code, expiresAt: latest.expires_at, submitted: latest.status === "pending" };
  }
  if (latest.status === "rejected" && isRejectReason(latest.reject_reason)) return { kind: "rejected", reason: latest.reject_reason };
  return { kind: "none" };
}

export function toTrustSummary(
  links: readonly SocialLinkRow[],
  identities: readonly IdentityRow[],
  requests: readonly VerificationRequestRow[] = [],
  now: Date = new Date(),
  latestIdSession: string | null = null,
  store: TrustStore | null = null,
): TrustSummary {
  const accounts = links
    .flatMap((row): TrustAccount[] => {
      if (!isSocialPlatform(row.platform)) return [];
      const verified = VERIFIED.has(row.verification);
      return [
        {
          platform: row.platform,
          handle: row.handle,
          verified,
          manual: verified ? { kind: "none" } : manualState(row.platform, row.handle, requests, now),
        },
      ];
    })
    .sort((a, b) => SOCIAL_PLATFORMS.indexOf(a.platform) - SOCIAL_PLATFORMS.indexOf(b.platform));
  const methods = new Set(identities.map((row) => row.method));
  const idDocument = methods.has("id_document");
  return {
    accounts,
    phone: methods.has("phone"),
    idDocument,
    idCheck: idDocument ? "none" : idCheckState(latestIdSession),
    store,
  };
}

function idCheckState(status: string | null): IdCheck {
  if (status === "review") return "checking";
  if (status === "resubmission_requested") return "retry";
  if (status === "declined") return "declined";
  return "none";
}

/** 호스트 자격(D-21): SNS 주소나 점포 주소만 있어도 된다 */
export function canHost(summary: Pick<TrustSummary, "accounts" | "phone" | "idDocument"> & { store?: TrustStore | null }): boolean {
  return summary.phone || summary.idDocument || summary.accounts.length > 0 || Boolean(summary.store);
}

/** 확인 배지: 인증된 SNS, 본인 인증, 또는 제휴 점포(D-21j) */
export function isVerifiedHost(summary: Pick<TrustSummary, "accounts" | "phone" | "idDocument"> & { store?: TrustStore | null }): boolean {
  return summary.phone || summary.idDocument || summary.accounts.some((account) => account.verified) || Boolean(summary.store?.partner);
}
