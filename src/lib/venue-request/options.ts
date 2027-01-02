import "server-only";

import { areaLabel, type FeedContext } from "@/lib/entry/context";
import type { Db } from "@/lib/rpc/call";
import { parseTimeRules, type TimeRules } from "@/lib/slot/create-time";
import { loadHostAccess } from "@/lib/slot/host-access";

/**
 * 장소 요청 화면(04 S4b, JT-701) 진입 판단과 표시 값. 사용자 세션으로 읽어 RLS가 그대로 적용된다.
 * 화면 표시용이며 최종 판단은 request_venue_slot이 한다(CATEGORY_DISABLED, NON_PARTNER_NOT_ALLOWED,
 * HOST_VERIFICATION_REQUIRED ...). 카테고리 이름으로 분기하지 않고 값(allow_non_partner_venue,
 * host_trust_required)만 읽는다.
 * - 카테고리: ?category=<code>. 없으면 비제휴 요청을 허용하는 활성 카테고리가 하나뿐일 때 그것을 쓴다
 * - 대안: 같은 지역(숙소면 숙소의 지역, 도보 시간순)의 제휴 장소 중 카테고리가 허용하는 유형 3곳.
 *   영업시간 데이터가 없어 시간으로 거르지 않는다
 */
export const ALTERNATIVES_LIMIT = 3;

export type RequestCategory = {
  code: string;
  label: string;
  /** 문구의 table/group 구분 */
  group: string;
  defaultMin: number;
  time: TimeRules;
};

export type PartnerAlternative = {
  id: string;
  name: string;
  walkMinutes: number | null;
  areaLabel: string | null;
};

export type RequestEntry =
  | { kind: "signedOut" }
  | { kind: "onboarding" }
  | { kind: "consent" }
  | { kind: "restricted" }
  | { kind: "notAllowed" }
  | { kind: "gate" }
  | { kind: "ready"; category: RequestCategory; alternatives: PartnerAlternative[] };

export class RequestOptionsError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`request options ${step} failed`);
  }
}

const CATEGORY_CODE = /^[a-z0-9_]{1,40}$/;

export async function loadRequestEntry(
  db: Db,
  { categoryParam, locale, context }: { categoryParam: string | null; locale: string; context: FeedContext | null },
): Promise<RequestEntry> {
  const access = await loadHostAccess(db).catch((error: unknown) => {
    const code = error instanceof Error && "code" in error ? String(error.code) : undefined;
    throw new RequestOptionsError("access", code);
  });
  if (access.kind === "signedOut" || access.kind === "onboarding" || access.kind === "consent" || access.kind === "restricted")
    return access;

  const categoriesRes = await db
    .from("activity_categories")
    .select("code, label_ko, label_en, group_code, default_min, allowed_venue_types, allow_non_partner_venue, host_trust_required, rules, non_partner_rules, default_duration_min")
    .eq("enabled", true)
    .eq("allow_non_partner_venue", true)
    .order("code");
  if (categoriesRes.error) throw new RequestOptionsError("categories", categoriesRes.error.code);

  const allowed = categoriesRes.data;
  const picked =
    categoryParam === null
      ? allowed.length === 1
        ? allowed[0]
        : undefined
      : CATEGORY_CODE.test(categoryParam)
        ? allowed.find((c) => c.code === categoryParam)
        : undefined;
  if (!picked) return { kind: "notAllowed" };

  // 게이트는 이 카테고리 값으로 정한다. access가 gate면 인증이 없다는 뜻이다
  if (picked.host_trust_required && access.kind === "gate") return { kind: "gate" };
  if (picked.host_trust_required && access.kind === "ready" && !(await canHostNow(db, access.userId))) {
    return { kind: "gate" };
  }

  const alternatives = await loadAlternatives(db, { types: picked.allowed_venue_types, locale, context });
  return {
    kind: "ready",
    category: {
      code: picked.code,
      label: locale === "ko" ? picked.label_ko : picked.label_en,
      group: picked.group_code,
      defaultMin: picked.default_min,
      time: parseTimeRules(picked.rules, picked.non_partner_rules, picked.default_duration_min),
    },
    alternatives,
  };
}

/** 호스트 자격(D-21): SNS 연결(미인증 포함), 본인 인증, 또는 점포 호스트. DB의 can_host와 같은 기준 */
async function canHostNow(db: Db, userId: string): Promise<boolean> {
  const [links, identities, stores] = await Promise.all([
    db.from("social_links").select("id", { count: "exact", head: true }).eq("user_id", userId),
    db.from("identity_verifications").select("id", { count: "exact", head: true }).eq("user_id", userId),
    db.from("store_hosts").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (links.error) throw new RequestOptionsError("social", links.error.code);
  if (identities.error) throw new RequestOptionsError("identity", identities.error.code);
  if (stores.error) throw new RequestOptionsError("store", stores.error.code);
  return (links.count ?? 0) > 0 || (identities.count ?? 0) > 0 || (stores.count ?? 0) > 0;
}

/** 같은 지역의 제휴 장소(카테고리 허용 유형) 3곳. 요청 시트와 거절된 요청 카드(JT-702)가 쓴다 */
export async function loadAlternatives(
  db: Db,
  { types, locale, context }: { types: string[]; locale: string; context: FeedContext | null },
): Promise<PartnerAlternative[]> {
  const [hotelRes, walkRes] = await Promise.all([
    context?.kind === "hotel"
      ? db.from("hotels").select("area_code").eq("id", context.hotelId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    context?.kind === "hotel"
      ? db.from("venue_walk_times").select("venue_id, walk_minutes").eq("hotel_id", context.hotelId)
      : Promise.resolve({ data: [] as { venue_id: string; walk_minutes: number }[], error: null }),
  ]);
  if (hotelRes.error) throw new RequestOptionsError("hotel", hotelRes.error.code);
  if (walkRes.error) throw new RequestOptionsError("walk", walkRes.error.code);
  const area = context?.kind === "hotel" ? (hotelRes.data?.area_code ?? null) : context?.kind === "area" ? context.areaCode : null;

  let query = db
    .from("venues")
    .select("id, name_ko, name_en, area_code, areas(label_ko, label_en)")
    .eq("source", "partner")
    .in("venue_type", types);
  if (area) query = query.eq("area_code", area);
  const venuesRes = await query;
  if (venuesRes.error) throw new RequestOptionsError("venues", venuesRes.error.code);

  const walk = new Map(walkRes.data.map((w) => [w.venue_id, w.walk_minutes]));
  return venuesRes.data
    .map((v) => ({
      id: v.id,
      name: locale === "ko" ? v.name_ko : (v.name_en ?? v.name_ko),
      walkMinutes: walk.get(v.id) ?? null,
      areaLabel: v.areas ? areaLabel(v.areas, locale) : null,
    }))
    .sort(
      (a, b) =>
        (a.walkMinutes ?? Number.POSITIVE_INFINITY) - (b.walkMinutes ?? Number.POSITIVE_INFINITY) ||
        a.name.localeCompare(b.name, locale),
    )
    .slice(0, ALTERNATIVES_LIMIT);
}
