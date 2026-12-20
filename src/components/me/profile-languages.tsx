"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { useToast } from "@/components/ui/toast";
import { LANGUAGES } from "@/lib/onboarding/schema";
import { saveLanguagesAction } from "@/lib/profile/actions";

type Language = (typeof LANGUAGES)[number];
const isLanguage = (value: string): value is Language => (LANGUAGES as readonly string[]).includes(value);

function sameSet(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value) => b.includes(value));
}

/** 사용 언어 수정(JT-505). 온보딩과 같은 칩, 1개 이상. 저장은 languages 칸만 바꾼다 */
export function ProfileLanguages({ initial }: { initial: string[] }) {
  const t = useTranslations("me");
  const tOnboarding = useTranslations("onboarding");
  const toast = useToast();
  const id = React.useId();
  const start = initial.filter(isLanguage);
  const [saved, setSaved] = React.useState<Language[]>(start);
  const [selected, setSelected] = React.useState<Language[]>(start);
  const [failed, setFailed] = React.useState(false);
  const empty = selected.length === 0;
  const unchanged = sameSet(selected, saved);

  function toggle(value: string) {
    if (!isLanguage(value)) return;
    setFailed(false);
    setSelected((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]));
  }

  async function save() {
    if (empty || unchanged) return;
    setFailed(false);
    // 칩 순서대로 저장한다
    const next = LANGUAGES.filter((value) => selected.includes(value));
    try {
      const result = await saveLanguagesAction(next);
      if (result.kind === "done") {
        setSaved(next);
        toast.show({ message: t("languagesSaved") });
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <h2 id={`${id}-title`} className="text-title text-ink">
        {tOnboarding("languages")}
      </h2>
      <FilterChips
        label={tOnboarding("languages")}
        className="flex-wrap"
        options={LANGUAGES.map((value) => ({ value, label: tOnboarding(`languageNames.${value}`) }))}
        selected={selected}
        onToggle={toggle}
      />
      {empty ? (
        <p id={`${id}-empty`} className="text-caption text-muted-foreground">
          {tOnboarding("errors.languages")}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-caption text-destructive">
          {t("saveError")}
        </p>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        aria-disabled={empty || unchanged || undefined}
        aria-describedby={empty ? `${id}-empty` : undefined}
        onClick={save}
      >
        {t("saveLanguages")}
      </Button>
    </section>
  );
}
