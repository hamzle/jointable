import { z } from "zod";

/**
 * 피드 필터(04 S2)는 주소의 검색 매개변수로 둔다. 공유·뒤로 가기에서 그대로 복원된다.
 * 값이 형식에 맞지 않으면 그 필터만 버린다(오류 화면을 띄우지 않는다).
 */
export const DATE_FILTERS = ["today", "tomorrow", "week"] as const;
export type DateFilter = (typeof DATE_FILTERS)[number];

/** 지역 스위치에서 "모든 지역"을 뜻하는 값. 숙소 컨텍스트의 기본 지역을 끈다. */
export const ALL_AREAS = "all";

const code = z.string().regex(/^[a-z0-9_]{1,40}$/);
const flag = z.literal("1");

const schema = z.object({
  group: code.optional().catch(undefined),
  cat: code.optional().catch(undefined),
  date: z.enum(DATE_FILTERS).optional().catch(undefined),
  women: flag.optional().catch(undefined),
  partner: flag.optional().catch(undefined),
  area: code.optional().catch(undefined),
});

export type FeedFilters = {
  group?: string;
  cat?: string;
  date?: DateFilter;
  women: boolean;
  partner: boolean;
  area?: string;
};

export type FeedSearchParams = Record<string, string | string[] | undefined>;

export function parseFeedFilters(params: FeedSearchParams): FeedFilters {
  const first = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const parsed = schema.parse({
    group: first("group"),
    cat: first("cat"),
    date: first("date"),
    women: first("women"),
    partner: first("partner"),
    area: first("area"),
  });
  return {
    group: parsed.group,
    cat: parsed.cat,
    date: parsed.date,
    women: parsed.women === "1",
    partner: parsed.partner === "1",
    area: parsed.area,
  };
}

/** 필터를 주소 검색 문자열로 되돌린다. 기본값은 빼서 주소를 짧게 둔다. */
export function feedQueryString(filters: FeedFilters): string {
  const query = new URLSearchParams();
  if (filters.group) query.set("group", filters.group);
  if (filters.cat) query.set("cat", filters.cat);
  if (filters.date) query.set("date", filters.date);
  if (filters.women) query.set("women", "1");
  if (filters.partner) query.set("partner", "1");
  if (filters.area) query.set("area", filters.area);
  const text = query.toString();
  return text ? `?${text}` : "";
}
