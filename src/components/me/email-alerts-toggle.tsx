"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useToast } from "@/components/ui/toast";
import { setEmailAlertsAction } from "@/lib/profile/actions";

/**
 * 이메일 알림 켜기·끄기(JT-605). 체크박스 역할의 스위치, 응답 뒤에 값이 바뀐다(낙관적 UI 없음).
 * 받는 알림: 확정, 자동 취소, 호스트 승계, 장소 요청 결과(02 3.8).
 */
export function EmailAlertsToggle({ initial }: { initial: boolean }) {
  const t = useTranslations("emailAlerts");
  const toast = useToast();
  const id = React.useId();
  const [enabled, setEnabled] = React.useState(initial);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState(false);

  async function toggle(next: boolean) {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      const result = await setEmailAlertsAction(next);
      if (result.kind === "done") {
        setEnabled(next);
        toast.show({ message: next ? t("on") : t("off") });
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
      <h2 id={`${id}-title`} className="text-title text-ink">
        {t("title")}
      </h2>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-body text-ink">
        {t("label")}
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
          aria-busy={pending || undefined}
          onChange={(event) => toggle(event.target.checked)}
          className="size-5 shrink-0 accent-(--jt-soju-700)"
        />
      </label>
      <p id={`${id}-hint`} className="text-caption text-muted-foreground">
        {t("hint")}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-caption text-destructive">
          {t("error")}
        </p>
      ) : null}
    </section>
  );
}
