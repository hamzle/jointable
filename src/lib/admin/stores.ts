import "server-only";
// 점포 호스트 관리(JT-312b, D-21i~k). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고,
// 쓰기는 runOperatorAction → admin_link_store / admin_unlink_store(service role).
// 점포 주소는 호스트가 되는 조건으로 로그인 사용자에게 이미 공개한 값이라 화면에 보여도 된다. 감사 로그에는 넣지 않는다.
import { z } from "zod";
import type { RpcOutcome } from "@/lib/rpc/result";
import { adminLinkStore, adminUnlinkStore } from "@/lib/rpc/server";
import { STORE_TYPES, type StoreType } from "@/lib/store/schema";
import { STORE_URL_KINDS, type StoreUrlKind } from "@/lib/store/url";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";

export const STORE_LIST_LIMIT = 200;

export type AdminStoreRow = {
  userId: string;
  name: string;
  storeType: StoreType;
  areaCode: string;
  /** 연결된 제휴 장소(없으면 null) */
  partner: { id: string; name: string } | null;
  createdAt: string;
};

export type AdminStore = AdminStoreRow & {
  address: string;
  url: string;
  urlKind: StoreUrlKind;
  linkedAt: string | null;
  owner: { name: string | null; deleted: boolean };
  /** 연결할 수 있는 제휴 장소: 활성이고 다른 점포에 연결되지 않은 곳 */
  options: { id: string; name: string; areaCode: string }[];
};

export class StoreLoadError extends Error {
  constructor(
    readonly step: "stores" | "owner" | "venues",
    readonly code: string,
  ) {
    super(`admin store ${step} failed`);
    this.name = "StoreLoadError";
  }
}

const COLUMNS =
  "user_id, created_at, linked_at, store_url, url_kind, venue:venues!store_hosts_venue_id_fkey(name_ko, venue_type, area_code, address), partner:venues!store_hosts_partner_venue_id_fkey(id, name_ko)";

type Row = {
  user_id: string;
  created_at: string;
  linked_at: string | null;
  store_url: string;
  url_kind: string;
  venue: { name_ko: string; venue_type: string; area_code: string; address: string } | null;
  partner: { id: string; name_ko: string } | null;
};

const asStoreType = (value: string | undefined): StoreType =>
  (STORE_TYPES as readonly string[]).includes(value ?? "") ? (value as StoreType) : "restaurant";

function toRow(row: Row): AdminStoreRow {
  return {
    userId: row.user_id,
    name: row.venue?.name_ko ?? "",
    storeType: asStoreType(row.venue?.venue_type),
    areaCode: row.venue?.area_code ?? "",
    partner: row.partner ? { id: row.partner.id, name: row.partner.name_ko } : null,
    createdAt: row.created_at,
  };
}

/** 점포 목록. 연결 안 된 점포 먼저(처리할 일), 그다음 최근 전환 순, 최대 200개 */
export async function loadStores(): Promise<AdminStoreRow[]> {
  const { data, error } = await createAdminClient()
    .from("store_hosts")
    .select(COLUMNS)
    .order("linked_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: false })
    .limit(STORE_LIST_LIMIT);
  if (error) throw new StoreLoadError("stores", error.code || "unknown");
  return (data as Row[]).map(toRow);
}

/** 점포 한 건(점포 계정의 사용자 id). 없거나 id 형식이 틀리면 null */
export async function loadAdminStore(userId: string): Promise<AdminStore | null> {
  if (!z.uuid().safeParse(userId).success) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("store_hosts").select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw new StoreLoadError("stores", error.code || "unknown");
  if (!data) return null;
  const row = data as Row;

  const [owner, venues, linked] = await Promise.all([
    admin.from("users").select("display_name, deleted_at").eq("id", userId).maybeSingle(),
    admin.from("venues").select("id, name_ko, area_code").eq("source", "partner").eq("active", true).order("name_ko"),
    admin.from("store_hosts").select("partner_venue_id").not("partner_venue_id", "is", null),
  ]);
  if (owner.error) throw new StoreLoadError("owner", owner.error.code || "unknown");
  if (venues.error) throw new StoreLoadError("venues", venues.error.code || "unknown");
  if (linked.error) throw new StoreLoadError("stores", linked.error.code || "unknown");
  const taken = new Set(linked.data.map((l) => l.partner_venue_id));

  return {
    ...toRow(row),
    address: row.venue?.address ?? "",
    url: row.store_url,
    urlKind: (STORE_URL_KINDS as readonly string[]).includes(row.url_kind) ? (row.url_kind as StoreUrlKind) : "website",
    linkedAt: row.linked_at,
    owner: { name: owner.data?.display_name ?? null, deleted: Boolean(owner.data?.deleted_at) },
    options: venues.data
      .filter((v) => !taken.has(v.id))
      .map((v) => ({ id: v.id, name: v.name_ko, areaCode: v.area_code })),
  };
}

/** RPC 결과 → 운영자 Action 결과 */
function toActionResult<T>(outcome: RpcOutcome<T>): OperatorActionResult<T> {
  if (outcome.ok) return { ok: true, data: outcome.data };
  return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
}

/** 점포 계정을 제휴 장소에 연결한다. 감사 로그: store.link, 대상 user, detail { venue_id } */
export async function linkStore(input: unknown): Promise<OperatorActionResult<{ venueId: string }>> {
  const parsed = z.object({ userId: z.uuid(), venueId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { userId, venueId } = parsed.data;
  return runOperatorAction(
    { action: "store.link", targetType: "user", targetId: userId, detail: { venue_id: venueId } },
    async ({ operatorId, admin }) =>
      toActionResult(await adminLinkStore(admin, { p_operator: operatorId, p_user_id: userId, p_venue_id: venueId })),
  );
}

/** 연결을 해제한다. 점포의 자기 장소가 다시 열린다. 감사 로그: store.unlink, 대상 user */
export async function unlinkStore(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = z.object({ userId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { userId } = parsed.data;
  return runOperatorAction({ action: "store.unlink", targetType: "user", targetId: userId }, async ({ operatorId, admin }) => {
    const outcome = await adminUnlinkStore(admin, { p_operator: operatorId, p_user_id: userId });
    return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
  });
}
