"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { FilterChips, type FilterChipOption } from "@/components/ui/filter-chips";
import { saveAreaContext } from "@/lib/entry/context";

/** 숙소 컨텍스트가 없을 때 지역을 고른다. 선택은 쿠키에만 남는다(DB 쓰기 없음). */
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
        router.refresh();
      }}
    />
  );
}
