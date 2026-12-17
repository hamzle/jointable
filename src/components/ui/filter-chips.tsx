"use client";

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { ICON_PROPS } from "./icon";

/**
 * 필터 칩 (05 6.7절): 가로 스크롤, 선택 시 soju-100 배경 + soju-700 글자 + 체크 아이콘.
 * 각 칩은 aria-pressed 토글 버튼이다. 선택 규칙(하나만/여러 개)은 onToggle을 받는 쪽이 정한다.
 */
export type FilterChipOption = { value: string; label: string };

export function FilterChips({
  label,
  options,
  selected,
  onToggle,
  className,
}: {
  /** 칩 묶음의 이름(스크린리더용) */
  label: string;
  options: FilterChipOption[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("-mx-4 flex gap-2 overflow-x-auto px-4 pb-1", className)}>
      {options.map((option) => {
        const isSelected = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onToggle(option.value)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-chip border px-4 text-label whitespace-nowrap transition-colors duration-(--jt-dur-fast) ease-jt",
              isSelected ? "border-soju-100 bg-soju-100 text-soju-700" : "border-border bg-surface text-ink",
            )}
          >
            {isSelected ? <Check {...ICON_PROPS} className="size-4" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
