import { getTranslations } from "next-intl/server";

import { isoToSeoulInput } from "@/lib/admin/request-fields";
import { REQUEST_TARGET_HOURS, type RequestDetail } from "@/lib/admin/venue-requests";
import type { AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { ApproveForm, ContactingForm, CuratedVenueForm, RejectForm } from "./request-actions";
import { categoryName } from "./request-queue";
import { RequestFlag, AdminRequestPill } from "./admin-request-pill";

/** 승인 폼의 기본 시간대: 희망 시각부터 이 길이 */
const DEFAULT_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * 장소 요청 한 건(JT-805): 왼쪽 요청 내용, 오른쪽 처리(넓은 화면). 좁은 화면에서는 위아래.
 * 처리 중(new, contacting)이면 확인 시작·승인·거절과 확인된 장소 추가, 승인 뒤 취소면 점포 통지 안내.
 */
export async function RequestDetailView({
  request,
  areas,
  selectedVenueId,
  locale,
}: {
  request: RequestDetail;
  areas: AreaOption[];
  selectedVenueId: string | null;
  locale: Locale;
}) {
  const t = await getTranslations("admin.requests");
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const windowLabel = (start: string, end: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE }).formatRange(
      new Date(start),
      new Date(end),
    );
  const venueName = (venue: { nameKo: string; nameEn: string | null }) => (locale === "ko" || !venue.nameEn ? venue.nameKo : venue.nameEn);
  const open = request.status === "new" || request.status === "contacting";
  const target = new Date(Date.parse(request.createdAt) + REQUEST_TARGET_HOURS * 60 * 60 * 1000);
  const person = (name: string | null) => name ?? t("unknownPerson");

  const initialVenue =
    request.venueOptions.find((venue) => venue.id === selectedVenueId)?.id ?? request.venueOptions[0]?.id ?? "";
  const start = isoToSeoulInput(request.desiredStart);
  const end = isoToSeoulInput(new Date(Date.parse(request.desiredStart) + DEFAULT_WINDOW_MS).toISOString());

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg break-words text-ink">{t("detailTitle", { place: request.placeName })}</h1>
        <AdminRequestPill status={request.status} />
        {request.overdue ? <RequestFlag testId="request-overdue">{t("overdue", { hours: REQUEST_TARGET_HOURS })}</RequestFlag> : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <dl
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-x-6 gap-y-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[12rem_minmax(0,1fr)]"
          data-testid="request-fields"
        >
          <dt className="text-label text-muted-foreground">{t("fields.category")}</dt>
          <dd className="text-body text-ink">{categoryName(request, locale)}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.place")}</dt>
          <dd className="text-body break-words text-ink">{request.placeName}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.address")}</dt>
          <dd className="text-body break-words text-ink">{request.placeAddress ?? "-"}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.link")}</dt>
          <dd className="text-body break-all text-ink">
            {request.placeLink ? (
              <a href={request.placeLink} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                {request.placeLink}
              </a>
            ) : (
              "-"
            )}
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.when")}</dt>
          <dd className="text-body text-ink tabular-nums">
            <time dateTime={request.desiredStart}>{time.format(new Date(request.desiredStart))}</time>
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.party")}</dt>
          <dd className="text-body text-ink">{t("partyCount", { count: request.partySize })}</dd>

          <dt className="text-label text-muted-foreground">{t("fields.note")}</dt>
          <dd className="text-body whitespace-pre-wrap break-words text-ink">
            {request.note ?? <span className="text-muted-foreground">{t("fields.noNote")}</span>}
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.requester")}</dt>
          <dd>
            <Link href={`/admin/users/${request.requester.id}`} className="inline-flex min-h-11 items-center text-body text-primary underline-offset-4 hover:underline">
              {person(request.requester.name)}
            </Link>
          </dd>

          <dt className="text-label text-muted-foreground">{t("fields.received")}</dt>
          <dd className="text-body text-ink tabular-nums">
            <time dateTime={request.createdAt}>{time.format(new Date(request.createdAt))}</time>
          </dd>

          {open ? (
            <>
              <dt className="text-label text-muted-foreground">{t("fields.target")}</dt>
              <dd className="text-body text-ink tabular-nums">
                <time dateTime={target.toISOString()}>{time.format(target)}</time>
                {request.overdue ? <span className="block text-body-sm text-danger-600">{t("overdueNote", { hours: REQUEST_TARGET_HOURS })}</span> : null}
              </dd>
            </>
          ) : null}

          <dt className="text-label text-muted-foreground">{t("fields.handled")}</dt>
          <dd className="text-body text-ink">{request.handledBy ? person(request.handledBy.name) : t("nobody")}</dd>

          {request.approvedVenue && request.approvedStart && request.approvedEnd && request.approvedPartyMax ? (
            <>
              <dt className="text-label text-muted-foreground">{t("fields.approved")}</dt>
              <dd className="text-body text-ink" data-testid="request-approved">
                {t("approvedValue", {
                  venue: venueName(request.approvedVenue),
                  window: windowLabel(request.approvedStart, request.approvedEnd),
                  count: request.approvedPartyMax,
                })}
              </dd>
            </>
          ) : null}

          {request.rejectReason ? (
            <>
              <dt className="text-label text-muted-foreground">{t("fields.declined")}</dt>
              <dd className="text-body text-ink" data-testid="request-declined">
                {t(`reasons.${request.rejectReason}`)}
              </dd>
            </>
          ) : null}

          {request.cancelledAt ? (
            <>
              <dt className="text-label text-muted-foreground">{t("fields.cancelled")}</dt>
              <dd className="text-body text-ink tabular-nums">
                <time dateTime={request.cancelledAt}>{time.format(new Date(request.cancelledAt))}</time>
              </dd>
            </>
          ) : null}

          {request.usedSlotId ? (
            <>
              <dt className="text-label text-muted-foreground">{t("fields.table")}</dt>
              <dd>
                <Link href={`/admin/tables/${request.usedSlotId}`} className="inline-flex min-h-11 items-center text-body text-primary underline-offset-4 hover:underline">
                  {t("openTable")}
                </Link>
              </dd>
            </>
          ) : null}
        </dl>

        <div className="flex min-w-0 flex-col gap-4">
          {open ? (
            <>
              {request.status === "new" ? <ContactingForm requestId={request.id} /> : null}
              <ApproveForm
                key={`${initialVenue}:${request.venueOptions.length}`}
                requestId={request.id}
                venues={request.venueOptions}
                initial={{ venueId: initialVenue, start, end, partyMax: request.partySize }}
              />
              <CuratedVenueForm requestId={request.id} areas={areas} venueTypes={request.allowedVenueTypes} />
              <RejectForm requestId={request.id} />
            </>
          ) : request.cancelledAfterApproval && request.approvedVenue && request.approvedStart && request.approvedEnd ? (
            <section className="flex flex-col gap-2 rounded-card border border-danger-600 bg-danger-100 p-4" data-testid="request-notify-panel" aria-labelledby="request-notify-title">
              <h2 id="request-notify-title" className="text-title text-ink">
                {t("notifyTitle")}
              </h2>
              <p className="text-body text-ink">
                {t("notifyBody", { venue: venueName(request.approvedVenue), window: windowLabel(request.approvedStart, request.approvedEnd) })}
              </p>
            </section>
          ) : (
            <p className="rounded-card border border-border bg-surface p-4 text-body text-muted-foreground">{t("closedNote")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
