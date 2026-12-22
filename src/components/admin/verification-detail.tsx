import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { VERIFICATION_TARGET_HOURS, type VerificationDetail } from "@/lib/admin/social-verifications";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { RequestFlag } from "./admin-request-pill";
import { ApproveVerificationForm, RejectVerificationForm } from "./verification-actions";
import { VerificationPill } from "./verification-pill";

/**
 * SNS 인증 요청 한 건(JT-806): 왼쪽 요청 내용과 프로필 열기, 오른쪽 승인·거절(넓은 화면). 좁은 화면에서는 위아래.
 * 프로필 주소는 앱이 플랫폼과 계정 ID로 만든다(DB에 저장하지 않음). 새 탭에서 열고 referrer를 보내지 않는다.
 */
export async function VerificationDetailView({ request, locale }: { request: VerificationDetail; locale: Locale }) {
  const t = await getTranslations("admin.verifications");
  const platform = (await getTranslations("social.platforms"))(request.platform);
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
  const person = (name: string | null) => name ?? t("unknownPerson");
  const target = request.submittedAt ? new Date(Date.parse(request.submittedAt) + VERIFICATION_TARGET_HOURS * 60 * 60 * 1000) : null;
  const open = request.status === "pending";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-title-lg break-all text-ink">{t("detailTitle", { platform, handle: request.handle })}</h1>
        <VerificationPill status={request.status} />
        {request.overdue ? <RequestFlag testId="verification-overdue">{t("overdue", { hours: VERIFICATION_TARGET_HOURS })}</RequestFlag> : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {request.profileUrl ? (
            <a
              href={request.profileUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              referrerPolicy="no-referrer"
              className="inline-flex min-h-11 items-center gap-2 self-start rounded-input border-[1.5px] border-primary bg-surface px-4 text-label text-soju-700"
              data-testid="verification-profile"
            >
              <ExternalLink {...ICON_PROPS} className="size-5" />
              {t("openProfile", { handle: request.handle, platform })}
              <span className="sr-only">{t("newTab")}</span>
            </a>
          ) : null}
          {open ? <p className="text-body-sm text-muted-foreground">{t("howTo", { code: request.code })}</p> : null}
          <dl
            className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-x-6 gap-y-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[12rem_minmax(0,1fr)]"
            data-testid="verification-fields"
          >
            <dt className="text-label text-muted-foreground">{t("fields.account")}</dt>
            <dd className="text-body break-all text-ink">
              {platform} @{request.handle}
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.code")}</dt>
            <dd className="text-title tracking-wider text-ink tabular-nums" translate="no" data-testid="verification-code">
              {request.code}
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.requester")}</dt>
            <dd>
              <Link
                href={`/admin/users/${request.requester.id}`}
                className="inline-flex min-h-11 items-center text-body text-primary underline-offset-4 hover:underline"
              >
                {person(request.requester.name)}
              </Link>
            </dd>

            {request.submittedAt ? (
              <>
                <dt className="text-label text-muted-foreground">{t("fields.submitted")}</dt>
                <dd className="text-body text-ink tabular-nums">
                  <time dateTime={request.submittedAt}>{time.format(new Date(request.submittedAt))}</time>
                </dd>
              </>
            ) : null}

            {open && target ? (
              <>
                <dt className="text-label text-muted-foreground">{t("fields.target")}</dt>
                <dd className="text-body text-ink tabular-nums">
                  <time dateTime={target.toISOString()}>{time.format(target)}</time>
                </dd>
              </>
            ) : null}

            <dt className="text-label text-muted-foreground">{t("fields.expires")}</dt>
            <dd className="text-body text-ink tabular-nums">
              <time dateTime={request.expiresAt}>{time.format(new Date(request.expiresAt))}</time>
            </dd>

            <dt className="text-label text-muted-foreground">{t("fields.handled")}</dt>
            <dd className="text-body text-ink">{request.handledBy ? person(request.handledBy.name) : t("nobody")}</dd>

            {request.rejectReason ? (
              <>
                <dt className="text-label text-muted-foreground">{t("fields.declined")}</dt>
                <dd className="text-body text-ink" data-testid="verification-declined">
                  {t(`reasons.${request.rejectReason}`)}
                </dd>
              </>
            ) : null}
          </dl>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {open ? (
            <>
              <ApproveVerificationForm requestId={request.id} code={request.code} handle={request.handle} />
              <RejectVerificationForm requestId={request.id} />
            </>
          ) : (
            <p className="rounded-card border border-border bg-surface p-4 text-body text-muted-foreground">
              {request.status === "expired" ? t("expiredNote") : t("closedNote")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
