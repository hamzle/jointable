import { z } from "zod";

/**
 * 카테고리별 확장 입력(slots.details)의 Zod 스키마 맵(CLAUDE.md 10절, 04 S4).
 * 키는 activity_categories.code. Phase 1은 모든 카테고리가 빈 객체이며, Phase 2에서 집결지 핀·난이도 등을 더한다.
 * 모든 카테고리 코드에 스키마가 있어야 한다(테스트가 DB의 코드 목록과 대조한다).
 */
export const DETAILS_SCHEMAS = {
  dining_meal: z.strictObject({}),
  dining_drink: z.strictObject({}),
  tour_palace: z.strictObject({}),
  tour_museum: z.strictObject({}),
  tour_trail: z.strictObject({}),
  show_kpop: z.strictObject({}),
} satisfies Record<string, z.ZodType<Record<string, unknown>>>;

export function detailsSchemaFor(code: string): z.ZodType<Record<string, unknown>> | null {
  return Object.hasOwn(DETAILS_SCHEMAS, code) ? DETAILS_SCHEMAS[code as keyof typeof DETAILS_SCHEMAS] : null;
}
