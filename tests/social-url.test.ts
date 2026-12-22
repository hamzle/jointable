import { describe, expect, it } from "vitest";
import { SOCIAL_PLATFORMS } from "@/lib/social/schema";
import { socialLinkTarget } from "@/lib/social/url";

// JT-211: 링크는 DB에 저장하지 않고 플랫폼과 계정 ID로 만든다(04 S3, 06 I-9)
describe("socialLinkTarget", () => {
  const expected = {
    instagram: { kind: "url", url: "https://www.instagram.com/anna.k_92/" },
    facebook: { kind: "url", url: "https://www.facebook.com/anna.k_92" },
    x: { kind: "url", url: "https://x.com/anna.k_92" },
    threads: { kind: "url", url: "https://www.threads.com/@anna.k_92" },
    tiktok: { kind: "url", url: "https://www.tiktok.com/@anna.k_92" },
    // 공개 프로필 URL을 ID만으로 만들 수 없어 ID 복사로 대체
    line: { kind: "copy", handle: "anna.k_92" },
    kakaotalk: { kind: "copy", handle: "anna.k_92" },
    wechat: { kind: "copy", handle: "anna.k_92" },
  } as const;

  it.each(SOCIAL_PLATFORMS)("builds the expected target for %s", (platform) => {
    expect(socialLinkTarget(platform, "anna.k_92")).toEqual(expected[platform]);
  });

  it("covers every supported platform", () => {
    expect(Object.keys(expected).sort()).toEqual([...SOCIAL_PLATFORMS].sort());
  });

  it("builds nothing for an unknown platform or a handle outside the stored format", () => {
    expect(socialLinkTarget("myspace", "anna")).toBeNull();
    expect(socialLinkTarget("instagram", "anna/../evil")).toBeNull();
    expect(socialLinkTarget("x", "javascript:alert(1)")).toBeNull();
    expect(socialLinkTarget("tiktok", "")).toBeNull();
  });
});

// JT-502(D-12): 수동 인증은 운영자가 열 수 있는 공개 프로필이 있는 플랫폼만. DB 목록과 같아야 한다
describe("canVerifyManually", () => {
  it("matches manual_verification_platforms() in the migration", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { canVerifyManually } = await import("@/lib/social/url");
    const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "20261229000000_social_verification.sql"), "utf8");
    const list = /manual_verification_platforms\(\)[\s\S]*?ARRAY\[([^\]]+)\]/.exec(sql)?.[1] ?? "";
    const db = [...list.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(SOCIAL_PLATFORMS.filter(canVerifyManually)).toEqual(db);
    expect(db).toEqual(["instagram", "facebook", "x", "threads", "tiktok"]);
  });
});
