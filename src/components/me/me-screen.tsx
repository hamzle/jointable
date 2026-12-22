import { BadgeCheck, ChevronRight, UserX, type LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { LocaleSwitcher } from "@/components/locale-switcher";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import { loadMyProfile } from "@/lib/profile/flow";
import { createClient } from "@/lib/supabase/server";
import { supportMailto } from "@/lib/support";
import { EmailAlerts } from "./email-alerts";
import { DeleteAccount } from "./delete-account";
import { MeError, MeSignedOut } from "./me-states";
import { ProfileAbout } from "./profile-about";
import { ProfileLanguages } from "./profile-languages";
import { ProfileNameForm } from "./profile-name-form";
import { SignOutButton } from "./sign-out-button";

/**
 * Me 화면 본문(04 1절, JT-505). 요청 시점에 세션으로 내 행을 읽는다.
 * 표시 이름·사용 언어는 수정, 성별·국적·연령대는 읽기 전용(고객지원으로 변경).
 * 신뢰 인증·차단 목록 링크, 앱 언어, 이메일 알림, 로그아웃, 탈퇴.
 */
export async function MeScreen() {
  const result = await loadMyProfile(await createClient());
  if (result.kind === "signedOut") return <MeSignedOut />;
  if (result.kind === "error") return <MeError />;

  const t = await getTranslations("me");
  const { profile } = result;
  return (
    <div className="flex flex-col gap-4">
      <ProfileNameForm initial={profile.displayName} />
      <ProfileLanguages initial={profile.languages} />
      <ProfileAbout profile={profile} supportHref={supportMailto(t("supportSubject"))} />
      <nav aria-label={t("linksLabel")} className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface">
        <LinkRow href="/me/trust" icon={BadgeCheck} label={t("trustLink")} />
        <LinkRow href="/me/blocks" icon={UserX} label={t("blocksLink")} />
      </nav>
      <div className="flex min-h-11 items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-2">
        <span aria-hidden className="text-body text-ink">
          {t("appLanguage")}
        </span>
        <LocaleSwitcher label={t("appLanguage")} />
      </div>
      <EmailAlerts />
      <SignOutButton />
      <DeleteAccount supportHref={supportMailto(t("deleteSupportSubject"))} />
    </div>
  );
}

function LinkRow({ href, icon: Icon, label }: { href: "/me/trust" | "/me/blocks"; icon: LucideIcon; label: string }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-3 px-4 py-3 text-body text-ink">
      <Icon {...ICON_PROPS} className="size-5 text-muted-foreground" />
      <span className="flex-1">{label}</span>
      <ChevronRight {...ICON_PROPS} className="size-5 text-muted-foreground" />
    </Link>
  );
}
