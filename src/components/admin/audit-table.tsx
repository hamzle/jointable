import { History } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { AUDIT_PAGE_SIZE, type AuditRow } from "@/lib/admin/audit";
import type { Messages } from "@/lib/i18n/messages";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";

// 행동 코드 → 문구 키(점 대신 밑줄). 새 운영자 행동을 만들면 여기와 messages에 함께 더한다
/** 감사 대상 종류별 운영자 화면 주소 */
const TARGET_PATHS: Partial<Record<string, "/admin/reports" | "/admin/users" | "/admin/tables" | "/admin/venues" | "/admin/hotels" | "/admin/requests" | "/admin/verifications">> = {
  report: "/admin/reports",
  user: "/admin/users",
  slot: "/admin/tables",
  venue: "/admin/venues",
  hotel: "/admin/hotels",
  venue_request: "/admin/requests",
  social_verification: "/admin/verifications",
};

const ACTION_KEYS: Partial<Record<string, keyof Messages["admin"]["audit"]["actions"]>> = {
  "session.mfa_verified": "session_mfa_verified",
  "report.set_status": "report_set_status",
  "user.suspend": "user_suspend",
  "user.unsuspend": "user_unsuspend",
  "slot.cancel": "slot_cancel",
  "venue.create": "venue_create",
  "venue.update": "venue_update",
  "venue.rotate_qr": "venue_rotate_qr",
  "venue.set_pin": "venue_set_pin",
  "benefit.create": "benefit_create",
  "benefit.update": "benefit_update",
  "hotel.create": "hotel_create",
  "hotel.update": "hotel_update",
  "hotel.rotate_code": "hotel_rotate_code",
  "hotel.walk_times": "hotel_walk_times",
  "venue_request.contacting": "venue_request_contacting",
  "venue_request.approve": "venue_request_approve",
  "venue_request.reject": "venue_request_reject",
  "venue.create_curated": "venue_create_curated",
  "venue.update_curated": "venue_update_curated",
  "social_verification.approve": "social_verification_approve",
  "social_verification.reject": "social_verification_reject",
};

/**
 * 최근 운영 기록 표(JT-801). 데스크톱 우선: 넓은 화면에서는 한 줄씩, 좁은 화면에서는 표만 가로로 스크롤한다.
 * 행동 이름은 문구가 있으면 문구로, 없으면 코드 그대로 보여 준다(새 행동이 문구보다 먼저 생길 수 있다).
 */
export async function AuditTable({ rows, locale }: { rows: AuditRow[] | null; locale: Locale }) {
  const t = await getTranslations("admin.audit");
  const titleId = "admin-audit-title";
  const heading = (
    <h2 id={titleId} className="text-title text-ink">
      {t("title")}
    </h2>
  );

  if (rows === null) {
    return (
      <section className="flex flex-col gap-3">
        {heading}
        <p className="text-body text-danger-600" role="alert">
          {t("error")}
        </p>
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="flex flex-col gap-3">
        {heading}
        <EmptyState icon={History} title={t("empty")} />
      </section>
    );
  }

  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone: TIME_ZONE });
  const actionLabel = (action: string) => {
    const key = ACTION_KEYS[action];
    return key ? t(`actions.${key}`) : action;
  };

  return (
    <section className="flex flex-col gap-3">
      {heading}
      <div className="relative overflow-x-auto rounded-card border border-border bg-surface" tabIndex={0} role="region" aria-labelledby={titleId}>
        <table className="w-full min-w-3xl border-collapse text-left text-body-sm text-ink">
          <caption className="px-4 py-2 text-left text-body-sm text-muted-foreground">
            {t("caption", { count: Math.min(rows.length, AUDIT_PAGE_SIZE) })}
          </caption>
          <thead className="bg-surface-sunken text-label">
            <tr>
              <th scope="col" className="px-4 py-2">{t("columns.time")}</th>
              <th scope="col" className="px-4 py-2">{t("columns.operator")}</th>
              <th scope="col" className="px-4 py-2">{t("columns.action")}</th>
              <th scope="col" className="px-4 py-2">{t("columns.target")}</th>
              <th scope="col" className="px-4 py-2">{t("columns.result")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border" data-testid="audit-row" data-action={row.action}>
                <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                  <time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time>
                </td>
                <td className="px-4 py-2">{row.operatorName ?? t("unknownOperator")}</td>
                <td className="px-4 py-2">{actionLabel(row.action)}</td>
                <td className="px-4 py-2 break-all text-muted-foreground">
                  {row.targetType && row.targetId && TARGET_PATHS[row.targetType] ? (
                    <Link
                      href={`${TARGET_PATHS[row.targetType]}/${row.targetId}`}
                      className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
                    >
                      {`${row.targetType} ${row.targetId}`}
                    </Link>
                  ) : row.targetType ? (
                    `${row.targetType} ${row.targetId ?? ""}`.trim()
                  ) : null}
                </td>
                <td className="px-4 py-2">{row.result === "ok" ? t("result.ok") : row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
