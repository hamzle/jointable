import { UserRoundCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SUSPENDED_LIST_LIMIT, type SuspendedUserRow } from "@/lib/admin/users";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";

/**
 * 사용자 id로 열기(JT-803). 자바스크립트 없이 동작하는 GET 폼: 서버가 ?id=를 검사해 상세로 보낸다.
 * 이름·이메일 검색은 두지 않는다(개인정보 조회 경로를 늘리지 않는다).
 */
export async function UserLookup({ invalid }: { invalid: boolean }) {
  const t = await getTranslations("admin.users.lookup");
  return (
    <form method="get" action="/admin/users" className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4" data-testid="user-lookup">
      <label htmlFor="user-lookup-id" className="text-label text-ink">
        {t("label")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="user-lookup-id"
          name="id"
          type="text"
          required
          autoComplete="off"
          spellCheck={false}
          aria-describedby={invalid ? "user-lookup-hint user-lookup-error" : "user-lookup-hint"}
          aria-invalid={invalid || undefined}
          className="min-h-11 min-w-0 flex-1 rounded-input border border-border-strong bg-surface px-3 text-body text-ink tabular-nums"
        />
        <Button type="submit">{t("submit")}</Button>
      </div>
      <p id="user-lookup-hint" className="text-caption text-muted-foreground">
        {t("hint")}
      </p>
      {invalid ? (
        <p id="user-lookup-error" className="text-body-sm text-danger-600" role="alert">
          {t("invalid")}
        </p>
      ) : null}
    </form>
  );
}

/** 정지 중인 사용자 표(최근 정지 순) */
export async function SuspendedUsers({ rows, locale }: { rows: SuspendedUserRow[] | null; locale: Locale }) {
  const t = await getTranslations("admin.users");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

  return (
    <section className="flex flex-col gap-3" aria-labelledby="suspended-users-title">
      <h2 id="suspended-users-title" className="text-title text-ink">
        {t("suspended.title")}
      </h2>
      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("listError")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState icon={UserRoundCheck} title={t("suspended.empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="suspended-users-caption">
          <table className="w-full min-w-xl border-collapse text-left text-body-sm text-ink">
            <caption id="suspended-users-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {rows.length >= SUSPENDED_LIST_LIMIT
                ? t("suspended.captionLimited", { count: SUSPENDED_LIST_LIMIT })
                : t("suspended.caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("suspended.columns.person")}</th>
                <th scope="col" className="px-4 py-2">{t("suspended.columns.since")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border" data-testid="suspended-row" data-user-id={row.id}>
                  <td className="px-4 py-2">
                    <Link
                      href={`/admin/users/${row.id}`}
                      className="inline-flex min-h-11 flex-col justify-center text-primary underline-offset-4 hover:underline"
                    >
                      <span>{row.name}</span>
                      <span className="text-caption text-muted-foreground tabular-nums">{row.id.slice(0, 8)}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    {row.suspendedAt ? <time dateTime={row.suspendedAt}>{time.format(new Date(row.suspendedAt))}</time> : t("suspended.unknownTime")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
