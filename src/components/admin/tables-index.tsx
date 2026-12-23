import { CalendarX } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { TABLE_LIST_LIMIT, type AdminTableRow } from "@/lib/admin/tables";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { TableStatusPill } from "./table-status-pill";
import { PersonName } from "./person-name";

/** 예정·진행 중인 모임 표(JT-804). 시작이 가까운 순 */
export async function ActiveTables({ rows, locale }: { rows: AdminTableRow[] | null; locale: Locale }) {
  const t = await getTranslations("admin.tables");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const linkClass = "inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline";

  return (
    <section className="flex flex-col gap-3" aria-labelledby="active-tables-title">
      <h2 id="active-tables-title" className="text-title text-ink">
        {t("listTitle")}
      </h2>
      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("listError")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState icon={CalendarX} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="active-tables-caption">
          <table className="w-full min-w-3xl border-collapse text-left text-body-sm text-ink">
            <caption id="active-tables-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {rows.length >= TABLE_LIST_LIMIT ? t("captionLimited", { count: TABLE_LIST_LIMIT }) : t("caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.start")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.title")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.host")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.seats")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top" data-testid="table-row" data-table-id={row.id}>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    <span className="inline-flex min-h-11 items-center">
                      <time dateTime={row.startTime}>{time.format(new Date(row.startTime))}</time>
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/admin/tables/${row.id}`} className={linkClass}>
                      {row.title}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/admin/users/${row.host.id}`} className={linkClass}>
                      <PersonName person={row.host} fallback={t("unknownPerson")} />
                    </Link>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <span className="inline-flex min-h-11 items-center">{t("seats", { joined: row.joined, max: row.max, min: row.min })}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="inline-flex min-h-11 items-center">
                      <TableStatusPill status={row.status} />
                    </span>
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
