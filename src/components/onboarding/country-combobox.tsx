"use client";

import { ChevronDown } from "lucide-react";
import { useLocale } from "next-intl";
import * as React from "react";

import { ICON_PROPS } from "@/components/ui/icon";
import { countryList, matchesCountry, type CountryCode } from "@/lib/onboarding/countries";
import { cn } from "@/lib/utils";

/**
 * 국가 검색 드롭다운(ARIA combobox + listbox). 이름이나 코드로 찾고, 각 항목은 국기 + 코드 + 이름.
 * 화살표로 이동, Enter로 선택, Esc로 목록만 닫는다(시트는 닫히지 않는다: bottom-sheet.tsx).
 */
export function CountryCombobox({
  id,
  value,
  onChange,
  invalid,
  describedBy,
  noResults,
}: {
  id: string;
  value: CountryCode | null;
  onChange: (code: CountryCode | null) => void;
  invalid: boolean;
  describedBy?: string;
  noResults: string;
}) {
  const locale = useLocale();
  const countries = React.useMemo(() => countryList(locale), [locale]);
  const selected = countries.find((c) => c.code === value) ?? null;
  const [query, setQuery] = React.useState(selected?.name ?? "");
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const listId = `${id}-list`;

  const results = React.useMemo(() => countries.filter((c) => matchesCountry(c, query)), [countries, query]);
  const optionId = (index: number) => `${id}-option-${results[index]?.code ?? index}`;

  React.useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
  });

  function choose(index: number) {
    const country = results[index];
    if (!country) return;
    onChange(country.code);
    setQuery(country.name);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      if (open) {
        event.preventDefault();
        choose(active);
      }
    } else if (event.key === "Escape" && open) {
      setOpen(false);
    }
  }

  return (
    <div>
      <div
        className={cn(
          // 입력 자체는 outline-none이라 감싼 상자에 포커스 링을 그린다(05 8절)
          "flex h-12 items-center gap-2 rounded-input border bg-surface px-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--jt-focus)",
          invalid ? "border-destructive" : "border-border-strong",
        )}
      >
        {selected ? (
          <span className="flex shrink-0 items-center gap-1 text-label text-ink" data-testid="country-selected">
            <span aria-hidden>{selected.flag}</span>
            {selected.code}
          </span>
        ) : null}
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && results.length > 0 ? optionId(active) : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
            if (value) onChange(null);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-body text-ink outline-none"
        />
        <ChevronDown {...ICON_PROPS} className="size-5 shrink-0 text-muted-foreground" />
      </div>
      <ul
        id={listId}
        role="listbox"
        hidden={!open}
        className="mt-1 max-h-64 overflow-y-auto rounded-input border border-border bg-surface py-1"
      >
        {results.map((country, index) => (
          <li
            key={country.code}
            id={optionId(index)}
            role="option"
            aria-selected={country.code === value}
            // 입력 포커스를 잃지 않도록 mousedown에서 기본 동작을 막는다
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
            className={cn(
              "flex min-h-11 cursor-pointer items-center gap-2 px-4 text-body text-ink",
              index === active && "bg-secondary",
            )}
          >
            <span aria-hidden>{country.flag}</span>
            <span className="w-8 shrink-0 text-label text-muted-foreground">{country.code}</span>
            {country.name}
          </li>
        ))}
        {results.length === 0 ? (
          <li role="presentation" className="px-4 py-3 text-body text-muted-foreground">
            {noResults}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
