import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";

/**
 * id로 열기(JT-803, JT-804). 자바스크립트 없이 동작하는 GET 폼: 서버가 ?id=를 검사해 상세로 보낸다.
 * 이름·이메일 검색은 두지 않는다(개인정보 조회 경로를 늘리지 않는다).
 */
export async function IdLookup({
  action,
  namespace,
  invalid,
  testId,
}: {
  action: "/admin/users" | "/admin/tables";
  namespace: "admin.users.lookup" | "admin.tables.lookup";
  invalid: boolean;
  testId: string;
}) {
  const t = await getTranslations(namespace);
  const inputId = `${testId}-id`;
  const hintId = `${testId}-hint`;
  const errorId = `${testId}-error`;
  return (
    <form method="get" action={action} className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4" data-testid={testId}>
      <label htmlFor={inputId} className="text-label text-ink">
        {t("label")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          name="id"
          type="text"
          required
          autoComplete="off"
          spellCheck={false}
          aria-describedby={invalid ? `${hintId} ${errorId}` : hintId}
          aria-invalid={invalid || undefined}
          className="min-h-11 min-w-0 flex-1 rounded-input border border-border-strong bg-surface px-3 text-body text-ink tabular-nums"
        />
        <Button type="submit">{t("submit")}</Button>
      </div>
      <p id={hintId} className="text-caption text-muted-foreground">
        {t("hint")}
      </p>
      {invalid ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {t("invalid")}
        </p>
      ) : null}
    </form>
  );
}
