"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { saveDisplayNameAction } from "@/lib/profile/actions";
import { DISPLAY_NAME_MAX, displayNameError, type DisplayNameError } from "@/lib/profile/schema";

/**
 * 표시 이름 수정(JT-505). 앞뒤 공백 제거 후 1~30자, 제어 문자 없음. 서버(DB CHECK)가 최종 판단한다.
 * 다른 사람에게는 first name만 보인다는 안내를 함께 둔다. 저장은 display_name 칸만 바꾼다.
 */
export function ProfileNameForm({ initial }: { initial: string }) {
  const t = useTranslations("me");
  const toast = useToast();
  const id = React.useId();
  const [saved, setSaved] = React.useState(initial);
  const [value, setValue] = React.useState(initial);
  const [invalid, setInvalid] = React.useState<DisplayNameError | null>(null);
  const [failed, setFailed] = React.useState(false);
  const unchanged = value.trim() === saved;

  async function save() {
    setFailed(false);
    const reason = displayNameError(value);
    if (reason) {
      setInvalid(reason);
      return;
    }
    if (unchanged) return;
    try {
      const result = await saveDisplayNameAction(value);
      if (result.kind === "done") {
        setSaved(result.displayName);
        setValue(result.displayName);
        toast.show({ message: t("nameSaved") });
      } else if (result.kind === "invalid") {
        setInvalid(result.reason);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    }
  }

  const describedBy = [`${id}-hint`, invalid ? `${id}-invalid` : null, failed ? `${id}-failed` : null]
    .filter(Boolean)
    .join(" ");

  return (
    <form
      aria-labelledby={`${id}-title`}
      noValidate
      onSubmit={(event) => event.preventDefault()}
      className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4"
    >
      <h2 id={`${id}-title`} className="text-title text-ink">
        {t("nameTitle")}
      </h2>
      <label htmlFor={`${id}-input`} className="text-label text-ink">
        {t("nameLabel")}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={`${id}-input`}
          type="text"
          name="displayName"
          autoComplete="name"
          maxLength={DISPLAY_NAME_MAX + 10}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setInvalid(null);
            setFailed(false);
          }}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          className="h-12 min-w-0 flex-1 rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive"
        />
        <Button type="submit" variant="secondary" size="sm" aria-disabled={unchanged || undefined} onClick={save}>
          {t("save")}
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-caption text-muted-foreground">
        {t("nameHint", { max: DISPLAY_NAME_MAX })}
      </p>
      {invalid ? (
        <p id={`${id}-invalid`} role="alert" className="text-caption text-destructive">
          {t(`nameErrors.${invalid}`, { max: DISPLAY_NAME_MAX })}
        </p>
      ) : null}
      {failed ? (
        <p id={`${id}-failed`} role="alert" className="text-caption text-destructive">
          {t("saveError")}
        </p>
      ) : null}
    </form>
  );
}
