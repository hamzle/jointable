import { BadgeCheck, CircleDashed, ShieldAlert, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { OAUTH_PLATFORMS, type OAuthResult } from "@/lib/social/oauth/platforms";
import { oauthClient } from "@/lib/social/oauth/providers";
import { createClient } from "@/lib/supabase/server";
import { loadTrust, TrustLoadError } from "@/lib/trust/load";
import { canHost, type TrustSummary } from "@/lib/trust/status";
import { cn } from "@/lib/utils";
import { SocialAccounts } from "./social-accounts";
import { TrustError, TrustSignedOut } from "./trust-states";
import { log } from "@/lib/log";

/**
 * 신뢰 인증 화면 본문(04 S6, JT-501). 요청 시점에 세션으로 내 SNS 연결과 본인 인증 결과를 읽는다(본인 행만, RLS).
 * 호스트 자격 문구는 표시용이고, 개설 가능 여부는 create_slot이 다시 판단한다.
 */
export async function TrustScreen({ oauthResult = null }: { oauthResult?: OAuthResult | null }) {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return <TrustSignedOut />;

  let summary: TrustSummary;
  try {
    summary = await loadTrust(db, userId);
  } catch (error) {
    log.error("trust", "load failed", { code: error instanceof TrustLoadError ? error.code : "thrown" });
    return <TrustError />;
  }

  const t = await getTranslations("trust");
  const eligible = canHost(summary);
  // 설정(클라이언트 ID·비밀값)이 있는 플랫폼만 OAuth 버튼을 보인다. 비밀값은 서버에만 있다
  const oauthPlatforms = OAUTH_PLATFORMS.filter((platform) => oauthClient(platform) !== null);
  const HostIcon = eligible ? ShieldCheck : ShieldAlert;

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
          eligible ? "bg-soju-100 text-soju-700" : "bg-ember-100 text-ember-text",
        )}
        data-testid="host-eligibility"
        data-eligible={eligible}
      >
        <HostIcon {...ICON_PROPS} className="mt-0.5 size-5 shrink-0" />
        {eligible ? t("host.eligible") : t("host.notEligible")}
      </p>

      <SocialAccounts accounts={summary.accounts} oauthPlatforms={oauthPlatforms} />

      <section aria-labelledby="trust-identity" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <h2 id="trust-identity" className="text-title text-ink">
          {t("identity.title")}
        </h2>
        <ul className="flex flex-col divide-y divide-border">
          <IdentityRow label={t("identity.phone")} verified={summary.phone} verifiedText={t("social.verified")} notText={t("social.notVerified")} />
          <IdentityRow label={t("identity.id")} verified={summary.idDocument} verifiedText={t("social.verified")} notText={t("social.notVerified")} />
        </ul>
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
