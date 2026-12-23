"use client";

import { BadgeCheck, CircleDashed, Info, Pencil, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { removeSocialLink, upsertSocialLink } from "@/lib/rpc/user";
import { SOCIAL_PLATFORMS, socialLinkSchema, type SocialPlatform } from "@/lib/social/schema";
import { createClient } from "@/lib/supabase/client";
import type { OAuthPlatform } from "@/lib/social/oauth/platforms";
import type { TrustAccount } from "@/lib/trust/status";
import { ManualVerify } from "./manual-verify";
import { OAuthVerify } from "./oauth-verify";

const FIELD_CLASS =
  "h-12 min-w-0 flex-1 rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive";

type Editing = { mode: "add" } | { mode: "edit"; account: TrustAccount };

/**
 * 신뢰 인증 화면의 SNS 계정 목록(04 S6, JT-501). 추가·수정은 upsert_social_link, 삭제는 remove_social_link(RPC만).
 * 계정 ID를 바꾸면 서버가 인증을 초기화한다(수정 시트에 안내). 저장·삭제가 끝나면 서버 컴포넌트를 다시 조회한다.
 * 수동 인증(Verify)은 ManualVerify(JT-502). OAuth 인증(JT-503)은 서버가 설정을 확인한 플랫폼(oauthPlatforms)의
 * 미인증 줄에만 보이고, 그때 코드 방식은 대안으로 남는다. 본인 인증은 JT-504.
 */
export function SocialAccounts({
  accounts,
  oauthPlatforms = [],
}: {
  accounts: TrustAccount[];
  oauthPlatforms?: readonly OAuthPlatform[];
}) {
  const t = useTranslations("trust.social");
  const tPlatforms = useTranslations("social.platforms");
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [removing, setRemoving] = React.useState<TrustAccount | null>(null);
  const available = SOCIAL_PLATFORMS.filter((p) => !accounts.some((a) => a.platform === p));
  const hasUnverified = accounts.some((a) => !a.verified);

  return (
    <section aria-labelledby="trust-social" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <h2 id="trust-social" className="text-title text-ink">
        {t("title")}
      </h2>
      {accounts.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {accounts.map((account) => {
            const platform = tPlatforms(account.platform);
            const oauth = account.verified ? undefined : oauthPlatforms.find((p) => p === account.platform);
            return (
              <li key={account.platform} className="flex flex-wrap items-center gap-2 py-2" data-testid={`account-${account.platform}`}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-label text-ink">{platform}</span>
                  <span className="truncate text-body-sm text-muted-foreground">@{account.handle}</span>
                </div>
                <VerificationStatus verified={account.verified} />
                <Button
                  variant="quiet"
                  size="icon"
                  aria-label={t("edit", { platform })}
                  onClick={() => setEditing({ mode: "edit", account })}
                >
                  <Pencil {...ICON_PROPS} />
                </Button>
                <Button variant="quiet" size="icon" aria-label={t("remove", { platform })} onClick={() => setRemoving(account)}>
                  <Trash2 {...ICON_PROPS} />
                </Button>
                {oauth ? (
                  <div className="flex basis-full">
                    <OAuthVerify platform={oauth} />
                  </div>
                ) : null}
                <ManualVerify account={account} alternative={oauth !== undefined} />
              </li>
            );
          })}
        </ul>
      )}
      {hasUnverified ? (
        <p className="flex gap-2 text-caption text-muted-foreground" data-testid="unverified-note">
          <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
          {t("unverifiedNote")}
        </p>
      ) : null}
      {available.length > 0 ? (
        <Button variant="secondary" className="w-full" onClick={() => setEditing({ mode: "add" })}>
          {t("add")}
        </Button>
      ) : null}

      <AccountSheet editing={editing} available={available} onClose={() => setEditing(null)} />
      <RemoveSheet account={removing} last={accounts.length === 1} onClose={() => setRemoving(null)} />
    </section>
  );
}

function VerificationStatus({ verified }: { verified: boolean }) {
  const t = useTranslations("trust.social");
  return verified ? (
    <span className="inline-flex items-center gap-1 rounded-chip bg-soju-100 px-2.5 py-1 text-caption whitespace-nowrap text-soju-700">
      <BadgeCheck {...ICON_PROPS} className="size-4" />
      {t("verified")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-chip bg-surface-sunken px-2.5 py-1 text-caption whitespace-nowrap text-muted-foreground">
      <CircleDashed {...ICON_PROPS} className="size-4" />
      {t("notVerified")}
    </span>
  );
}

type FieldErrors = { platform?: string; handle?: string };

/** 추가(플랫폼 선택) 또는 수정(플랫폼 고정, ID 변경 시 인증 초기화 안내). 동의는 저장할 때마다 받는다(02 2.5) */
function AccountSheet({
  editing,
  available,
  onClose,
}: {
  editing: Editing | null;
  available: readonly SocialPlatform[];
  onClose: () => void;
}) {
  const t = useTranslations("trust.social");
  const tSocial = useTranslations("social");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const id = React.useId();
  const [platform, setPlatform] = React.useState<SocialPlatform | null>(null);
  const [handle, setHandle] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  // 시트를 열 때마다 입력을 처음 상태로
  const [openedFor, setOpenedFor] = React.useState<Editing | null>(null);
  if (editing !== openedFor) {
    setOpenedFor(editing);
    setPlatform(editing?.mode === "edit" ? editing.account.platform : null);
    setHandle(editing?.mode === "edit" ? editing.account.handle : "");
    setConsent(false);
    setErrors({});
    setSubmitError(null);
  }

  const ids = {
    handle: `${id}-handle`,
    platformError: `${id}-platform-error`,
    handleError: `${id}-handle-error`,
    consentReason: `${id}-consent-reason`,
    submitError: `${id}-submit-error`,
  };
  const rpcText = (code: string) => tErrors(`rpc.${code as "DEFAULT"}`);
  const editingPlatform = editing?.mode === "edit" ? tSocial(`platforms.${editing.account.platform}`) : "";

  async function save() {
    if (!consent) return;
    const parsed = socialLinkSchema.safeParse({ platform, handle, consent });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "platform") next.platform = tSocial("errors.platform");
        if (field === "handle") next.handle = rpcText("INVALID_HANDLE");
      }
      setErrors(next);
      return;
    }
    setErrors({});
    const outcome = await upsertSocialLink(createClient(), {
      p_platform: parsed.data.platform,
      p_handle: parsed.data.handle,
      p_consent: parsed.data.consent,
    });
    if (outcome.ok) {
      onClose();
      router.refresh();
      return;
    }
    if (outcome.kind === "business" && outcome.code === "INVALID_HANDLE") return setErrors({ handle: rpcText("INVALID_HANDLE") });
    if (outcome.kind === "business" && outcome.code === "UNSUPPORTED_PLATFORM") {
      return setErrors({ platform: rpcText("UNSUPPORTED_PLATFORM") });
    }
    const message = rpcErrorMessage(outcome, locale);
    setSubmitError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : rpcText("DEFAULT"));
  }

  return (
    <BottomSheet
      open={editing !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title={editing?.mode === "edit" ? t("editTitle", { platform: editingPlatform }) : t("addTitle")}
      footer={
        <div className="flex flex-col gap-2">
          {!consent ? (
            <p id={ids.consentReason} className="text-caption text-muted-foreground">
              {rpcText("CONSENT_REQUIRED")}
            </p>
          ) : null}
          {submitError ? (
            <p id={ids.submitError} role="alert" className="text-caption text-destructive">
              {submitError}
            </p>
          ) : null}
          <Button
            className="w-full"
            aria-disabled={!consent || undefined}
            aria-describedby={!consent ? ids.consentReason : submitError ? ids.submitError : undefined}
            onClick={save}
          >
            {t("save")}
          </Button>
        </div>
      }
    >
      <form className="flex flex-col gap-5" noValidate onSubmit={(event) => event.preventDefault()}>
        {editing?.mode === "add" ? (
          <div className="flex flex-col gap-2">
            <p className="text-label text-ink" aria-hidden>
              {tSocial("platform")}
            </p>
            <FilterChips
              label={tSocial("platform")}
              options={available.map((value) => ({ value, label: tSocial(`platforms.${value}`) }))}
              selected={platform ? [platform] : []}
              onToggle={(value) => {
                setPlatform(value as SocialPlatform);
                setErrors((e) => ({ ...e, platform: undefined }));
              }}
              className="flex-wrap"
            />
            {errors.platform ? (
              <p id={ids.platformError} className="text-caption text-destructive">
                {errors.platform}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.handle} className="text-label text-ink">
            {tSocial("handle")}
          </label>
          <div className="flex items-center gap-2">
            <span aria-hidden className="text-body text-muted-foreground">
              @
            </span>
            <input
              id={ids.handle}
              type="text"
              name="handle"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={handle}
              onChange={(event) => {
                setHandle(event.target.value);
                setErrors((e) => ({ ...e, handle: undefined }));
              }}
              aria-invalid={errors.handle ? true : undefined}
              aria-describedby={[errors.handle ? ids.handleError : null, editing?.mode === "edit" ? `${id}-edit-note` : null]
                .filter(Boolean)
                .join(" ") || undefined}
              className={FIELD_CLASS}
            />
          </div>
          {errors.handle ? (
            <p id={ids.handleError} className="text-caption text-destructive">
              {errors.handle}
            </p>
          ) : null}
          {editing?.mode === "edit" ? (
            <p id={`${id}-edit-note`} className="flex gap-2 text-caption text-muted-foreground">
              <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
              {t("editNote")}
            </p>
          ) : null}
        </div>

        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-body text-ink">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-(--jt-soju-700)"
          />
          {tSocial("consent")}
        </label>
      </form>
    </BottomSheet>
  );
}

/** 삭제 확인. 마지막 계정이면 모든 모임의 공개가 꺼진다고 안내한다(remove_social_link 부작용, 02 2.6) */
function RemoveSheet({ account, last, onClose }: { account: TrustAccount | null; last: boolean; onClose: () => void }) {
  const t = useTranslations("trust.social");
  const tPlatforms = useTranslations("social.platforms");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [shownFor, setShownFor] = React.useState<TrustAccount | null>(null);
  if (account !== shownFor) {
    setShownFor(account);
    setError(null);
  }
  // 닫히는 동안에도 제목이 비지 않게 마지막 계정을 기억한다
  const [lastShown, setLastShown] = React.useState<TrustAccount | null>(null);
  if (account && account !== lastShown) setLastShown(account);
  const platform = lastShown ? tPlatforms(lastShown.platform) : "";

  async function remove() {
    if (!account) return;
    const outcome = await removeSocialLink(createClient(), { p_platform: account.platform });
    if (outcome.ok) {
      onClose();
      router.refresh();
      return;
    }
    const message = rpcErrorMessage(outcome, locale);
    setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
  }

  return (
    <BottomSheet
      open={account !== null}
      onOpenChange={(open) => (open ? null : onClose())}
      title={t("removeTitle", { platform })}
      description={last ? t("removeLast") : t("removeOther")}
      footer={
        <div className="flex flex-col gap-2">
          {error ? (
            <p role="alert" className="text-caption text-destructive">
              {error}
            </p>
          ) : null}
          <Button variant="destructive" className="w-full" onClick={remove}>
            {t("removeConfirm")}
          </Button>
          <Button variant="quiet" offlineSafe className="w-full" onClick={onClose}>
            {t("keep")}
          </Button>
        </div>
      }
    />
  );
}
