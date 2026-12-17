"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { FilterChips, type FilterChipOption } from "@/components/ui/filter-chips";
import { ALL_AREAS, DATE_FILTERS, feedQueryString, type FeedFilters as Filters } from "@/lib/feed/filters";
import { useRouter } from "@/lib/i18n/navigation";

/**
 * 피드 필터(04 S2): 날짜, 카테고리, Women-only·Partner places only, 지역 스위치(숙소 컨텍스트일 때).
 * 값은 주소(?date=&cat=&women=1&partner=1&area=)에 두고, 바뀌면 서버 컴포넌트가 다시 조회한다.
 */
const ALL_CATEGORIES = "";

export function FeedFilters({
  filters,
  categories,
  areas,
  area,
  contextArea,
  showAreaSwitch,
}: {
  filters: Filters;
  categories: FilterChipOption[];
  areas: FilterChipOption[];
  area: string | null;
  contextArea: string | null;
  showAreaSwitch: boolean;
}) {
  const t = useTranslations("feed.filters");
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  // 다시 조회하는 동안에도 누른 칩이 바로 선택돼 보이게 한다
  const [current, setCurrent] = React.useOptimistic(filters);

  const apply = (next: Filters) => {
    startTransition(() => {
      setCurrent(next);
      router.replace(`/${feedQueryString(next)}`, { scroll: false });
    });
  };

  const selectedArea = current.area === ALL_AREAS ? ALL_AREAS : (current.area ?? area ?? ALL_AREAS);

  return (
    <div className="flex flex-col gap-2" data-pending={pending || undefined} aria-busy={pending || undefined}>
      {showAreaSwitch ? (
        <FilterChips
          label={t("area")}
          options={[{ value: ALL_AREAS, label: t("allAreas") }, ...areas]}
          selected={[selectedArea]}
          onToggle={(value) => {
            if (value === selectedArea) return;
            // 숙소 지역이 기본값이므로 그 지역을 고르면 매개변수를 뺀다
            apply({ ...current, area: value === contextArea ? undefined : value });
          }}
        />
      ) : null}
      <FilterChips
        label={t("date")}
        options={DATE_FILTERS.map((value) => ({ value, label: t(value) }))}
        selected={current.date ? [current.date] : []}
        onToggle={(value) => {
          const date = DATE_FILTERS.find((d) => d === value);
          apply({ ...current, date: current.date === date ? undefined : date });
        }}
      />
      {categories.length > 1 ? (
        <FilterChips
          label={t("category")}
          options={[{ value: ALL_CATEGORIES, label: t("allCategories") }, ...categories]}
          selected={[current.cat ?? ALL_CATEGORIES]}
          onToggle={(value) => apply({ ...current, cat: value === ALL_CATEGORIES ? undefined : value })}
        />
      ) : null}
      <FilterChips
        label={t("more")}
        options={[
          { value: "women", label: t("womenOnly") },
          { value: "partner", label: t("partnerOnly") },
        ]}
        selected={[current.women ? "women" : null, current.partner ? "partner" : null].filter((v) => v !== null)}
        onToggle={(value) =>
          apply(value === "women" ? { ...current, women: !current.women } : { ...current, partner: !current.partner })
        }
      />
    </div>
  );
}
