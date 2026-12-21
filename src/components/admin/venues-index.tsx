import { Store } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { VENUE_LIST_LIMIT, type AdminVenueRow, type AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { VenueActivePill } from "./venue-active-pill";

/** 제휴 장소 표(JT-807). 표시 중인 장소 먼저, 이름순 */
export async function PartnerVenues({ rows, areas, locale }: { rows: AdminVenueRow[] | null; areas: AreaOption[]; locale: Locale }) {
  const t = await getTranslations("admin.venues");
  const ko = locale === "ko";
  const areaLabel = new Map(areas.map((area) => [area.code, ko ? area.labelKo : area.labelEn]));
  const cell = "inline-flex min-h-11 items-center";

  return (
    <section className="flex flex-col gap-3" aria-labelledby="partner-venues-title">
      <h2 id="partner-venues-title" className="text-title text-ink">
        {t("listTitle")}
      </h2>
      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("listError")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Store} title={t("empty")} />
      ) : (
        <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="partner-venues-caption">
          <table className="w-full min-w-3xl border-collapse text-left text-body-sm text-ink">
            <caption id="partner-venues-caption" className="px-4 py-2 text-left text-body-sm text-muted-foreground">
              {rows.length >= VENUE_LIST_LIMIT ? t("captionLimited", { count: VENUE_LIST_LIMIT }) : t("caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-4 py-2">{t("columns.name")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.area")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.type")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.concurrent")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.benefits")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.pin")}</th>
                <th scope="col" className="px-4 py-2">{t("columns.status")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border align-top" data-testid="venue-row" data-venue-id={row.id}>
                  <td className="px-4 py-2">
                    <Link href={`/admin/venues/${row.id}`} className="inline-flex min-h-11 flex-col justify-center text-primary underline-offset-4 hover:underline">
                      <span lang="ko">{row.nameKo}</span>
                      {row.nameEn ? (
                        <span lang="en" className="text-caption text-muted-foreground">
                          {row.nameEn}
                        </span>
                      ) : null}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{areaLabel.get(row.areaCode) ?? row.areaCode}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{t(`types.${row.venueType}`)}</span>
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    <span className={cell}>{row.maxConcurrentSlots}</span>
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    <span className={cell}>{row.activeBenefits}</span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={cell}>{row.pinSet ? t("pin.set") : t("pin.notSet")}</span>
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
