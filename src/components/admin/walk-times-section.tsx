import { getTranslations } from "next-intl/server";

import type { WalkTimeRow } from "@/lib/admin/walk-times";
import { WalkTimesUpload } from "./walk-times-upload";

/**
 * 숙소 상세의 도보 시간(JT-808, D-7): 지금 값(가까운 순), 양식 내려받기, CSV 올리기.
 * 값은 운영자가 지도 앱의 도보 경로 시간을 재서 넣는다. 앱은 계산하지 않는다.
 */
export async function WalkTimesSection({ hotelId, rows }: { hotelId: string; rows: WalkTimeRow[] | null }) {
  const t = await getTranslations("admin.hotels.walk");
  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-surface p-4"
      aria-labelledby="walk-times-title"
      data-testid="walk-times-section"
    >
      <h2 id="walk-times-title" className="text-title text-ink">
        {t("title")}
      </h2>
      <p className="text-body-sm text-muted-foreground">{t("description")}</p>

      {rows === null ? (
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      ) : rows.length === 0 ? (
        <p className="text-body text-ink" data-testid="walk-times-empty">
          {t("empty")}
        </p>
      ) : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="walk-times-caption">
          <table className="w-full border-collapse text-left text-body-sm text-ink" data-testid="walk-times-table">
            <caption id="walk-times-caption" className="pb-2 text-left text-body-sm text-muted-foreground">
              {t("caption", { count: rows.length })}
            </caption>
            <thead className="bg-surface-sunken text-label">
              <tr>
                <th scope="col" className="px-3 py-2">
                  {t("columns.venue")}
                </th>
                <th scope="col" className="px-3 py-2">
                  {t("columns.minutes")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.venueId} className="border-t border-border" data-venue-id={row.venueId}>
                  <td className="px-3 py-2">
                    {row.name}
                    {row.active ? null : <span className="ml-2 text-caption text-muted-foreground">{t("hidden")}</span>}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{t("minutes", { count: row.minutes })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <WalkTimesUpload hotelId={hotelId} />
    </section>
  );
}
