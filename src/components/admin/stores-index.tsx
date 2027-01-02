import { Store } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { STORE_LIST_LIMIT, type AdminStoreRow } from "@/lib/admin/stores";
import type { AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";

/** 점포 표(JT-312b). 연결 안 된 점포 먼저, 최근 전환 순 */
export async function StoresTable({ rows, areas, locale }: { rows: AdminStoreRow[] | null; areas: AreaOption[]; locale: Locale }) {
  const t = await getTranslations("admin.stores");
  const tType = await getTranslations("trust.store.types");
  const ko = locale === "ko";
  const areaLabel = new Map(areas.map((area) => [area.code, ko ? area.labelKo : area.labelEn]));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: TIME_ZONE });
  const cell = "inline-flex min-h-11 items-center";

  return (
    <section className="flex flex-col gap-3" aria-labelledby="stores-title">
      <h2 id="stores-title" className="text-title text-ink">
        {t("listTitle")}
      </h2>
      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("listError")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Store} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="stores-caption">
          <table className="w-full min-w-2xl border-collapse text-left text-body-sm text-ink">
            <caption id="stores-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {rows.length >= STORE_LIST_LIMIT ? t("captionLimited", { count: STORE_LIST_LIMIT }) : t("caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.name")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.type")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.area")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.partner")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.since")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId} className="border-t border-border align-top" data-testid="store-row" data-user-id={row.userId}>
                  <td className="px-4 py-2">
                    <Link href={`/admin/stores/${row.userId}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{tType(row.storeType)}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{areaLabel.get(row.areaCode) ?? row.areaCode}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={row.partner ? cell : `${cell} text-muted-foreground`}>{row.partner?.name ?? t("notLinked")}</span>
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    <span className={cell}>{date.format(new Date(row.createdAt))}</span>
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
