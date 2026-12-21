import { Hotel } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { HOTEL_LIST_LIMIT, type AdminHotelRow } from "@/lib/admin/hotels";
import type { AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { VenueActivePill } from "./venue-active-pill";

/** 숙소 표(JT-809). 표시 중인 숙소 먼저, 이름순 */
export async function HotelsTable({ rows, areas, locale }: { rows: AdminHotelRow[] | null; areas: AreaOption[]; locale: Locale }) {
  const t = await getTranslations("admin.hotels");
  const ko = locale === "ko";
  const areaLabel = new Map(areas.map((area) => [area.code, ko ? area.labelKo : area.labelEn]));
  const cell = "inline-flex min-h-11 items-center";

  return (
    <section className="flex flex-col gap-3" aria-labelledby="hotels-title">
      <h2 id="hotels-title" className="text-title text-ink">
        {t("listTitle")}
      </h2>
      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("listError")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Hotel} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="hotels-caption">
          <table className="w-full min-w-2xl border-collapse text-left text-body-sm text-ink">
            <caption id="hotels-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {rows.length >= HOTEL_LIST_LIMIT ? t("captionLimited", { count: HOTEL_LIST_LIMIT }) : t("caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.name")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.area")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.walkTimes")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top" data-testid="hotel-row" data-hotel-id={row.id}>
                  <td className="px-4 py-2">
                    <Link href={`/admin/hotels/${row.id}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{areaLabel.get(row.areaCode) ?? row.areaCode}</span>
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    <span className={cell}>{row.walkTimes}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>
                      <VenueActivePill active={row.active} />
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
