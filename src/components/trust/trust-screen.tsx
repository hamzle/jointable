import { BadgeCheck, CircleDashed, ShieldAlert, ShieldCheck } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { areaLabel } from "@/lib/entry/context";
import { veriffConfig } from "@/lib/identity/veriff";
import { cachedAreas } from "@/lib/master/cache";
import { OAUTH_PLATFORMS, type OAuthResult } from "@/lib/social/oauth/platforms";
import { oauthClient } from "@/lib/social/oauth/providers";
import { createClient } from "@/lib/supabase/server";
import { loadTrust, TrustLoadError } from "@/lib/trust/load";
import { canHost, isVerifiedHost, type TrustSummary } from "@/lib/trust/status";
import { cn } from "@/lib/utils";
import { IdentityVerify } from "./identity-verify";
import { SocialAccounts } from "./social-accounts";
import { StoreHost } from "./store-host";
import { TrustError, TrustSignedOut } from "./trust-states";
import { log } from "@/lib/log";

/**
 * 신뢰 인증 화면 본문(04 S6, JT-501). 요청 시점에 세션으로 내 SNS 연결과 본인 인증 결과를 읽는다(본인 행만, RLS).
 * 호스트 자격 문구는 표시용이고, 개설 가능 여부는 create_slot이 다시 판단한다.
 */
export async function TrustScreen({
  oauthResult = null,
  identitySubmitted = false,
}: {
  oauthResult?: OAuthResult | null;
  /** Veriff 화면에서 돌아왔다(?identity=submitted). 결과 웹훅이 아직 안 왔을 수 있다 */
  identitySubmitted?: boolean;
}) {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <TrustSignedOut />;

  let summary: TrustSummary;
  let areas: { code: string; label: string }[];
  try {
    const locale = await getLocale();
    const [loaded, areaRows] = await Promise.all([loadTrust(db, userId), cachedAreas()]);
    summary = loaded;
    areas = areaRows.map((area) => ({ code: area.code, label: areaLabel(area, locale) }));
  } catch (error) {
    log.error("trust", "load failed", { code: error instanceof TrustLoadError ? error.code : "thrown" });
    return <TrustError />;
  }

  const t = await getTranslations("trust");
  const eligible = canHost(summary);
  const verified = isVerifiedHost(summary);
  // 설정(클라이언트 ID·비밀값)이 있는 플랫폼만 OAuth 버튼을 보인다. 비밀값은 서버에만 있다
  const oauthPlatforms = OAUTH_PLATFORMS.filter((platform) => oauthClient(platform) !== null);
  const HostIcon = verified ? ShieldCheck : ShieldAlert;
  // 본인 인증(JT-504, D-5): 설정이 있을 때만 시작 버튼. 휴대폰 인증은 MVP에서 뺐다
  const identityAvailable = !summary.idDocument && veriffConfig() !== null;
  const idCheckText =
    summary.idCheck === "checking" || (identitySubmitted && summary.idCheck === "none")
      ? t("identity.checking")
      : summary.idCheck === "retry"
        ? t("identity.retry")
        : summary.idCheck === "declined"
          ? t("identity.declined")
          : null;

  return (
    <>
      {oauthResult ? (
        <p
          role="status"
          className={cn(
            "rounded-card p-4 text-body",
            oauthResult === "verified" ? "bg-soju-100 text-soju-700" : "bg-surface-sunken text-ink",
          )}
          data-testid="oauth-result"
        >
          {t(`oauthResult.${oauthResult}`)}
        </p>
      ) : null}
      <p
        className={cn(
          "flex gap-2 rounded-card p-4 text-body",
          verified ? "bg-soju-100 text-soju-700" : eligible ? "bg-surface-sunken text-ink" : "bg-ember-100 text-ember-text",
        )}
        data-testid="host-eligibility"
        data-eligible={eligible}
        data-verified={verified}
      >
        <HostIcon {...ICON_PROPS} className="mt-0.5 size-5 shrink-0" />
        {verified ? t("host.eligible") : eligible ? t("host.unverified") : t("host.notEligible")}
      </p>

      <SocialAccounts accounts={summary.accounts} oauthPlatforms={oauthPlatforms} />

      <StoreHost store={summary.store} areas={areas} />

      <section aria-labelledby="trust-identity" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <h2 id="trust-identity" className="text-title text-ink">
          {t("identity.title")}
        </h2>
        <ul className="flex flex-col divide-y divide-border">
          <IdentityRow label={t("identity.id")} verified={summary.idDocument} verifiedText={t("social.verified")} notText={t("social.notVerified")} />
        </ul>
        {!summary.idDocument && idCheckText ? (
          <p className="text-body-sm text-ink" role="status" data-testid="identity-status">
            {idCheckText}
          </p>
        ) : null}
        {identityAvailable && summary.idCheck !== "checking" ? <IdentityVerify retry={summary.idCheck !== "none"} /> : null}
        {!summary.idDocument && !identityAvailable ? (
          <p className="text-caption text-muted-foreground" data-testid="identity-unavailable">
            {t("identity.unavailable")}
          </p>
        ) : null}
        <p className="text-caption text-muted-foreground">{t("identity.note")}</p>
      </section>

      <section aria-labelledby="trust-visibility" className="flex flex-col gap-1">
        <h2 id="trust-visibility" className="text-title text-ink">
          {t("visibility.title")}
        </h2>
        <p className="text-body-sm text-muted-foreground">{t("visibility.tables")}</p>
        <p className="text-body-sm text-muted-foreground">{t("visibility.hosts")}</p>
      </section>
    </>
  );
}

function IdentityRow({
  label,
  verified,
  verifiedText,
  notText,
}: {
  label: string;
  verified: boolean;
  verifiedText: string;
  notText: string;
}) {
  const Icon = verified ? BadgeCheck : CircleDashed;
  return (
    <li className="flex min-h-11 items-center justify-between gap-2 py-2">
      <span className="text-label text-ink">{label}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-chip px-2.5 py-1 text-caption whitespace-nowrap",
          verified ? "bg-soju-100 text-soju-700" : "bg-surface-sunken text-muted-foreground",
        )}
      >
        <Icon {...ICON_PROPS} className="size-4" />
        {verified ? verifiedText : notText}
      </span>
    </li>
  );
}
