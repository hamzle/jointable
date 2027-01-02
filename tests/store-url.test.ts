import { describe, expect, it } from "vitest";

import { storeHostSchema } from "@/lib/store/schema";
import { normalizeStoreUrl, storeUrlKind } from "@/lib/store/url";

// DB의 store_url_kind(store_hosts.test.sql)와 같은 표다
describe("storeUrlKind (JT-312, D-21 ④)", () => {
  it.each([
    ["https://map.naver.com/p/entry/place/123", "naver_map"],
    ["https://m.place.naver.com/restaurant/1", "naver_map"],
    ["https://place.map.kakao.com/123", "kakao_map"],
    ["https://www.google.com/maps/place/x", "google_maps"],
    ["https://maps.google.com/?q=x", "google_maps"],
    ["https://Mapo-Kitchen.co.kr/about", "website"],
  ])("accepts %s as %s", (url, kind) => {
    expect(storeUrlKind(url)).toBe(kind);
  });

  it.each([
    "http://mapo-kitchen.co.kr",
    "https://maps.app.goo.gl/abc",
    "https://naver.me/abc",
    "https://bit.ly/abc",
    "https://sub.bit.ly/abc",
    "https://user@example.com",
    "https://example.com:8443/",
    "https://127.0.0.1/",
    "https://localhost/",
    "https://www.google.com/search?q=x",
    "https://exa mple.com",
    "javascript:alert(1)",
    `https://example.com/${"a".repeat(500)}`,
  ])("rejects %s", (url) => {
    expect(storeUrlKind(url)).toBeNull();
  });

  it("lowercases only the host", () => {
    expect(normalizeStoreUrl("  https://MAP.naver.com/p/ABC  ")).toBe("https://map.naver.com/p/ABC");
  });
});

describe("storeHostSchema", () => {
  const valid = { name: " Mapo Kitchen ", storeType: "guesthouse", areaCode: "hongdae", address: "Seoul", url: "https://map.kakao.com/?q=x" };

  it("trims and passes a valid store", () => {
    expect(storeHostSchema.parse(valid)).toEqual({ ...valid, name: "Mapo Kitchen" });
  });

  it("names the field that failed", () => {
    const fields = (input: object) =>
      (storeHostSchema.safeParse({ ...valid, ...input }).error?.issues ?? []).map((i) => [i.path[0], i.message]);
    expect(fields({ name: "  " })).toEqual([["name", "name"]]);
    expect(fields({ storeType: "palace" })).toEqual([["storeType", "storeType"]]);
    expect(fields({ areaCode: "" })).toEqual([["areaCode", "area"]]);
    expect(fields({ address: "x".repeat(201) })).toEqual([["address", "address"]]);
    expect(fields({ url: "https://naver.me/x" })).toEqual([["url", "url"]]);
  });
});
