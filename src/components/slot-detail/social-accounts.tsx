"use client";

import { BadgeCheck, Copy, ExternalLink, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import type { SocialPlatform } from "@/lib/social/schema";
import { socialLinkTarget } from "@/lib/social/url";
import type { HostStore } from "@/lib/slot/social";

/**
 * 참가자 행의 "View accounts"(04 S3 SNS 영역). 계정은 get_slot_social_links가 돌려준 것만 받는다.
 * - 공개 프로필 URL이 있는 플랫폼은 "You're leaving JoinTable" 안내 뒤 새 탭으로 연다(링크는 앱이 만든다)
 * - LINE·KakaoTalk·WeChat은 ID 복사로 대체한다(06 I-9)
 * - 호스트가 점포 호스트면 점포 이름과 지도·홈페이지 주소를 맨 위에 보인다(JT-312). 점포 주소도 같은 안내 뒤에 연다
 * 안내는 같은 시트 안에서 내용만 바꾼다(시트를 겹쳐 열지 않는다).
 */
export type MemberAccount = { platform: SocialPlatform; handle: string; verified: boolean };

export function MemberAccounts({
  name,
  group,
  accounts,
  store,
}: {
  name: string;
  group: string;
  accounts: MemberAccount[];
  store?: HostStore | null;
}) {
  const t = useTranslations("slotDetail.accounts");
  const tPlatform = useTranslations("social.platforms");
  const tStore = useTranslations("trust.store.urlKinds");
  const tBadge = useTranslations("badges.trust.account");
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  // label은 플랫폼 이름 또는 점포 주소 종류(Naver Map, Website 등)
  const [leaving, setLeaving] = React.useState<{ label: string; url: string } | null>(null);

  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next) setLeaving(null);
  };

  const copy = async (platform: SocialPlatform, handle: string) => {
    const label = tPlatform(platform);
    try {
      await navigator.clipboard.writeText(handle);
      toast.show({ message: t("copied", { platform: label }) });
    } catch {
      toast.show({ tone: "error", message: t("copyFailed") });
    }
  };

  const leavingLabel = leaving?.label ?? "";

  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        className="px-0"
        aria-haspopup="dialog"
        aria-label={t("viewLabel", { name })}
        offlineSafe
        onClick={() => setOpen(true)}
      >
        {t("view")}
      </Button>
      <BottomSheet
        open={open}
        onOpenChange={openChange}
        title={leaving ? t("leavingTitle") : t("title", { name })}
        description={leaving ? t("leavingBody", { platform: leavingLabel }) : t("description", { group })}
        footer={
          leaving ? (
            <div className="flex flex-col gap-2">
              <Button asChild className="w-full">
                <a href={leaving.url} target="_blank" rel="noopener noreferrer" onClick={() => openChange(false)}>
                  {t("continue", { platform: leavingLabel })}
                  <ExternalLink {...ICON_PROPS} />
                </a>
              </Button>
              <Button variant="secondary" offlineSafe className="w-full" onClick={() => setLeaving(null)}>
                {t("back")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {leaving ? null : (
          <ul className="flex flex-col divide-y divide-border" data-testid="member-accounts">
            {store ? (
              <li className="flex flex-col gap-1 py-3" data-testid="host-store">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <Store {...ICON_PROPS} className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                    <div className="flex min-w-0 flex-col">
                      <span className="text-label text-muted-foreground">{tStore(store.kind)}</span>
                      <span className="truncate text-body text-ink">{store.name}</span>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    offlineSafe
                    aria-label={t("openLabel", { platform: tStore(store.kind) })}
                    onClick={() => setLeaving({ label: tStore(store.kind), url: store.url })}
                  >
                    {t("open")}
                  </Button>
                </div>
              </li>
            ) : null}
            {accounts.map((account) => {
              const label = tPlatform(account.platform);
              const target = socialLinkTarget(account.platform, account.handle);
              if (!target) return null;
              return (
                <li key={account.platform} className="flex flex-col gap-1 py-3" data-platform={account.platform}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-label text-muted-foreground">{label}</span>
                      <span className="truncate text-body text-ink">{account.handle}</span>
                    </div>
                    {target.kind === "url" ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        offlineSafe
                        aria-label={t("openLabel", { platform: label })}
                        onClick={() => setLeaving({ label, url: target.url })}
                      >
                        {t("open")}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        offlineSafe
                        aria-label={t("copyLabel", { platform: label })}
                        onClick={() => copy(account.platform, target.handle)}
                      >
                        <Copy {...ICON_PROPS} />
                        {t("copy")}
                      </Button>
                    )}
                  </div>
                  {account.verified ? (
                    <span className="inline-flex w-fit items-center gap-1 rounded-chip bg-indigo-100 px-2 py-0.5 text-caption text-indigo-600">
                      <BadgeCheck {...ICON_PROPS} className="size-4" />
                      {tBadge("label")}
                    </span>
                  ) : null}
                  {target.kind === "copy" ? (
                    <p className="text-body-sm text-muted-foreground">{t("copyHint", { platform: label })}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>
    </>
  );
}
