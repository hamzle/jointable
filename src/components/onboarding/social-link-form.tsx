"use client";

import { Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { ICON_PROPS } from "@/components/ui/icon";
import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { upsertSocialLink } from "@/lib/rpc/user";
import { SOCIAL_PLATFORMS, socialLinkSchema, type SocialPlatform } from "@/lib/social/schema";
import { createClient } from "@/lib/supabase/client";

const FIELD_CLASS =
  "h-12 min-w-0 flex-1 rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive";

type FieldErrors = { platform?: string; handle?: string; consent?: string };

/**
 * 온보딩 2단계(선택): SNS 계정 연결(04 S1, 02 2.5). 주소만 입력한 계정은 미인증이며 호스트 자격이 아니다.
 * 건너뛰어도 게스트로 참여할 수 있다. 어느 쪽이든 끝나면 onDone으로 보존한 의도를 이어서 실행한다.
 */
export function SocialLinkForm({ onDone }: { onDone: () => Promise<void> | void }) {
  const t = useTranslations("social");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const id = React.useId();
  const [platform, setPlatform] = React.useState<SocialPlatform | null>(null);
  const [handle, setHandle] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const ids = {
    handle: `${id}-handle`,
    platformError: `${id}-platform-error`,
    handleError: `${id}-handle-error`,
    consentReason: `${id}-consent-reason`,
    submitError: `${id}-submit-error`,
  };
  const rpcText = (code: string) => tErrors(`rpc.${code as "DEFAULT"}`);

  async function addAccount() {
    if (!consent) return;
    const parsed = socialLinkSchema.safeParse({ platform, handle, consent });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "platform") next.platform = t("errors.platform");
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
      setSubmitError(null);
      await onDone();
      return;
    }
    // 입력과 관련된 코드는 해당 입력 옆에 보인다
    if (outcome.kind === "business" && outcome.code === "INVALID_HANDLE") {
      setErrors({ handle: rpcText("INVALID_HANDLE") });
      return;
    }
    if (outcome.kind === "business" && outcome.code === "UNSUPPORTED_PLATFORM") {
      setErrors({ platform: rpcText("UNSUPPORTED_PLATFORM") });
      return;
    }
    const message = rpcErrorMessage(outcome, locale);
    setSubmitError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : rpcText("DEFAULT"));
  }

  return (
    <form className="flex flex-col gap-6" noValidate onSubmit={(event) => event.preventDefault()}>
      <p className="text-body text-muted-foreground">{t("intro")}</p>

      <div className="flex flex-col gap-2">
        <p className="text-label text-ink" aria-hidden>
          {t("platform")}
        </p>
        <FilterChips
          label={t("platform")}
          options={SOCIAL_PLATFORMS.map((value) => ({ value, label: t(`platforms.${value}`) }))}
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

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.handle} className="text-label text-ink">
          {t("handle")}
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
            aria-describedby={errors.handle ? ids.handleError : undefined}
            className={FIELD_CLASS}
          />
        </div>
        {errors.handle ? (
          <p id={ids.handleError} className="text-caption text-destructive">
            {errors.handle}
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
        {t("consent")}
      </label>

      <p className="flex gap-2 text-caption text-muted-foreground">
        <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
        {t("skipNote")}
      </p>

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
          type="submit"
          className="w-full"
          aria-disabled={!consent || undefined}
          aria-describedby={!consent ? ids.consentReason : submitError ? ids.submitError : undefined}
          onClick={addAccount}
        >
          {t("add")}
        </Button>
        <Button type="button" variant="quiet" offlineSafe className="w-full" onClick={() => onDone()}>
          {t("skip")}
        </Button>
      </div>
    </form>
  );
}
