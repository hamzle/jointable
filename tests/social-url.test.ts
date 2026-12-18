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
