import { describe, expect, it } from "vitest";

import { canHost, isVerifiedHost, toTrustStore, toTrustSummary, type TrustAccount, type VerificationRequestRow } from "@/lib/trust/status";

describe("toTrustSummary", () => {
  it("keeps known platforms in a fixed order and reads verification", () => {
    const summary = toTrustSummary(
      [
        { platform: "tiktok", handle: "anna", verification: "unverified" },
        { platform: "myspace", handle: "old", verification: "verified_oauth" },
        { platform: "instagram", handle: "anna.kr", verification: "verified_manual" },
      ],
      [{ method: "phone" }],
    );
    expect(summary).toEqual({
      accounts: [
        { platform: "instagram", handle: "anna.kr", verified: true, manual: { kind: "none" } },
        { platform: "tiktok", handle: "anna", verified: false, manual: { kind: "none" } },
      ],
      phone: true,
      idDocument: false,
      idCheck: "none",
      store: null,
    });
  });
});

describe("store host (JT-312)", () => {
  const row = {
    store_url: "https://map.naver.com/p/1",
    url_kind: "naver_map",
    venues: { name_ko: "Mapo Kitchen", venue_type: "hotel", area_code: "hongdae", address: "Seoul Mapo-gu 1" },
  };

  it("reads the store venue and link", () => {
    expect(toTrustStore(row)).toEqual({
      name: "Mapo Kitchen",
      storeType: "hotel",
      areaCode: "hongdae",
      address: "Seoul Mapo-gu 1",
      url: "https://map.naver.com/p/1",
      urlKind: "naver_map",
      partner: null,
    });
    expect(toTrustStore({ ...row, partner: { name_ko: "연남 한상", name_en: "Yeonnam Hansang" } })?.partner).toEqual({
      nameKo: "연남 한상",
      nameEn: "Yeonnam Hansang",
    });
  });

  it("drops rows it can't read", () => {
    expect(toTrustStore(null)).toBeNull();
    expect(toTrustStore({ ...row, venues: null })).toBeNull();
    expect(toTrustStore({ ...row, venues: { ...row.venues, venue_type: "palace" } })).toBeNull();
    expect(toTrustStore({ ...row, url_kind: "ftp" })).toBeNull();
  });

  it("a store alone lets you host, but it isn't a verified badge", () => {
    const store = toTrustStore(row);
    const summary = { accounts: [], phone: false, idDocument: false, store };
    expect(canHost(summary)).toBe(true);
    expect(isVerifiedHost(summary)).toBe(false);
    expect(canHost({ ...summary, store: null })).toBe(false);
  });

  it("a store linked to a partner place is a verified host (D-21j)", () => {
    const store = toTrustStore({ ...row, partner: { name_ko: "연남 한상", name_en: null } });
    expect(isVerifiedHost({ accounts: [], phone: false, idDocument: false, store })).toBe(true);
  });
});

describe("manual verification state (JT-502)", () => {
  const NOW = new Date("2026-12-22T00:00:00Z");
  const link = (platform: string, handle = "anna") => ({ platform, handle, verification: "unverified" });
  const req = (over: Partial<VerificationRequestRow>): VerificationRequestRow => ({
    id: "00000000-0000-4000-a000-0000000000r1",
    platform: "instagram",
    handle: "anna",
    code: "JT-7KQ2MX",
    status: "issued",
    expires_at: "2026-12-25T00:00:00Z",
    reject_reason: null,
    created_at: "2026-12-21T00:00:00Z",
    ...over,
  });
  const manual = (links: ReturnType<typeof link>[], requests: VerificationRequestRow[]) =>
    toTrustSummary(links, [], requests, NOW).accounts.map((a) => a.manual);

  it("marks platforms without a public profile as unavailable", () => {
    expect(manual([link("line"), link("kakaotalk"), link("wechat")], [])).toEqual([
      { kind: "unavailable" },
      { kind: "unavailable" },
      { kind: "unavailable" },
    ]);
  });

  it("uses the newest request for the same account ID", () => {
    expect(manual([link("instagram")], [])).toEqual([{ kind: "none" }]);
    expect(manual([link("instagram")], [req({})])).toEqual([
      { kind: "open", requestId: "00000000-0000-4000-a000-0000000000r1", code: "JT-7KQ2MX", expiresAt: "2026-12-25T00:00:00Z", submitted: false },
    ]);
    expect(manual([link("instagram")], [req({ status: "pending" })])[0]).toMatchObject({ kind: "open", submitted: true });
    expect(
      manual([link("instagram")], [req({ status: "rejected", reject_reason: "private_account", created_at: "2026-12-21T05:00:00Z" }), req({ status: "cancelled" })]),
    ).toEqual([{ kind: "rejected", reason: "private_account" }]);
    // 다른 계정 ID로 만든 요청은 보지 않는다
    expect(manual([link("instagram", "new.id")], [req({ status: "pending" })])).toEqual([{ kind: "none" }]);
  });

  it("shows an expired code once its time has passed", () => {
    expect(manual([link("instagram")], [req({ status: "pending", expires_at: "2026-12-21T23:59:00Z" })])).toEqual([{ kind: "expired" }]);
  });

  it("does not show request state for verified accounts", () => {
    const summary = toTrustSummary([{ platform: "instagram", handle: "anna", verification: "verified_manual" }], [], [req({ status: "approved" })], NOW);
    expect(summary.accounts[0]!.manual).toEqual({ kind: "none" });
  });
});

describe("canHost and isVerifiedHost", () => {
  const none = { accounts: [] as TrustAccount[], phone: false, idDocument: false };
  const unverified: TrustAccount = { platform: "x", handle: "a", verified: false, manual: { kind: "none" } };
  const verified: TrustAccount = { ...unverified, verified: true };

  it("hosting needs any social account or an identity check (D-21)", () => {
    expect(canHost(none)).toBe(false);
    // 주소만 입력한 계정도 호스트 자격이다
    expect(canHost({ ...none, accounts: [unverified] })).toBe(true);
    expect(canHost({ ...none, accounts: [verified] })).toBe(true);
    expect(canHost({ ...none, phone: true })).toBe(true);
    expect(canHost({ ...none, idDocument: true })).toBe(true);
  });

  it("the verified badge needs a verified account or an identity check", () => {
    expect(isVerifiedHost(none)).toBe(false);
    expect(isVerifiedHost({ ...none, accounts: [unverified] })).toBe(false);
    expect(isVerifiedHost({ ...none, accounts: [verified] })).toBe(true);
    expect(isVerifiedHost({ ...none, idDocument: true })).toBe(true);
  });
});
