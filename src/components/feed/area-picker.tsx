"use client";

import { useRouter } from "next/navigation";

import * as React from "react";

import { FilterChips, type FilterChipOption } from "@/components/ui/filter-chips";
import { saveAreaContext } from "@/lib/entry/context";

/** 숙소 컨텍스트가 없을 때 지역을 고른다. 선택은 쿠키에만 남는다(DB 쓰기 없음). 피드의 기본 지역이 된다. */
export function AreaPicker({
  label,
  options,
  selected,
}: {
  label: string;
  options: FilterChipOption[];
  selected: string | null;
}) {
  const router = useRouter();
  const [current, setCurrent] = React.useState(selected);

  return (
    <FilterChips
      label={label}
      options={options}
      selected={current ? [current] : []}
      onToggle={(value) => {
        setCurrent(value);
        saveAreaContext(value);
        // 주소의 지역 스위치(?area=)가 쿠키보다 앞서므로, 남아 있으면 지운다
        const query = new URLSearchParams(window.location.search);
        if (query.has("area")) {
          query.delete("area");
          const rest = query.toString();
          router.replace(`${window.location.pathname}${rest ? `?${rest}` : ""}`, { scroll: false });
        } else {
          router.refresh();
        }
      }}
    />
  );
}
