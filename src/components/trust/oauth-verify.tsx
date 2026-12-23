"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import type { OAuthPlatform } from "@/lib/social/oauth/platforms";

/**
 * SNS OAuth 인증 시작(JT-503, D-6). 저장된 계정 줄에서만 보이고, 서버 라우트로 이동해 제공자 로그인 화면을 연다.
 * 제공자가 알려 준 사용자 이름이 저장된 계정 ID와 같을 때만 서버가 인증한다. 결과는 /me/trust?oauth=<결과>로 돌아온다.
 */
export function OAuthVerify({ platform }: { platform: OAuthPlatform }) {
  const t = useTranslations("trust.social.verify");
  const name = useTranslations("social.platforms")(platform);
  return (
    <Button asChild variant="secondary" size="sm">
      {/* API 라우트라 로케일 링크가 아니라 일반 링크로 이동한다(전체 페이지 이동) */}
      <a href={`/api/social/oauth/${platform}/start`} aria-label={t("oauthLabel", { platform: name })} data-testid={`oauth-${platform}`}>
        {t("oauth", { platform: name })}
      </a>
    </Button>
  );
}
