import { describe, expect, it } from "vitest";

import { EMPTY_PLACE, freeVenue, mapsSearchUrl, placeErrors } from "@/lib/slot/free-place";
import { isNonPartnerFlow } from "@/lib/slot/create-time";
import { parseTimeRules } from "@/lib/slot/create-time";
import type { CreateCategory } from "@/lib/slot/create-venues";

// JT-313: 장소 직접 입력 형식, 3~5단계의 장소 값, 지도 검색 링크
const meal: CreateCategory = {
  code: "dining_meal",
  label: "Korean Meal",
  allowedVenueTypes: ["restaurant", "hotel"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: true,
  allowFreeVenue: true,
  group: "dining",
  defaultMin: 4,
  defaultMax: 6,
  time: parseTimeRules({ min_lead_hours: 3 }, { min_lead_hours: 6 }, 90),
};

describe("free place", () => {
  it("checks the name, area and address", () => {
    expect(placeErrors(EMPTY_PLACE)).toEqual({ name: "nameRequired", address: "addressRequired", areaCode: "areaRequired" });
    expect(placeErrors({ name: "a".repeat(81), address: "b".repeat(201), areaCode: "hongdae" })).toEqual({
      name: "nameTooLong",
      address: "addressTooLong",
    });
    expect(placeErrors({ name: " Kitchen ", address: " Seoul ", areaCode: "hongdae" })).toEqual({});
  });

  it("builds a user_added place that uses partner time rules", () => {
    const venue = freeVenue(meal, { name: " Kitchen ", address: "Seoul", areaCode: "hongdae" }, [
      { code: "hongdae", label: "Hongdae / Yeonnam" },
    ]);
    expect(venue).toMatchObject({ id: "free", name: "Kitchen", venueType: "restaurant", source: "user_added", areaLabel: "Hongdae / Yeonnam" });
    expect(isNonPartnerFlow(meal, venue)).toBe(false);
  });

  it("opens the address only as a Google Maps search", () => {
    expect(mapsSearchUrl(" 서울 마포구 9 & 1 ")).toBe(
      "https://www.google.com/maps/search/?api=1&query=%EC%84%9C%EC%9A%B8%20%EB%A7%88%ED%8F%AC%EA%B5%AC%209%20%26%201",
    );
    expect(mapsSearchUrl("javascript:alert(1)")).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=javascript%3Aalert/);
  });
});
