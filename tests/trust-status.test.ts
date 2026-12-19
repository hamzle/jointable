import { describe, expect, it } from "vitest";

import { canHost, toTrustSummary } from "@/lib/trust/status";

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
        { platform: "instagram", handle: "anna.kr", verified: true },
        { platform: "tiktok", handle: "anna", verified: false },
      ],
      phone: true,
      idDocument: false,
    });
  });
});

describe("canHost", () => {
  const none = { accounts: [], phone: false, idDocument: false };
  it("needs a verified account or an identity check", () => {
    expect(canHost(none)).toBe(false);
    // 주소만 입력한 계정은 호스트 자격이 아니다
    expect(canHost({ ...none, accounts: [{ platform: "x", handle: "a", verified: false }] })).toBe(false);
    expect(canHost({ ...none, accounts: [{ platform: "x", handle: "a", verified: true }] })).toBe(true);
    expect(canHost({ ...none, phone: true })).toBe(true);
    expect(canHost({ ...none, idDocument: true })).toBe(true);
  });
});
