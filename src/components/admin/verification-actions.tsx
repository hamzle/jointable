"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { resolveVerificationAction } from "@/lib/admin/actions";
import { useRouter } from "@/lib/i18n/navigation";
import { VERIFICATION_REJECT_REASONS, type VerificationRejectReason } from "@/lib/trust/status";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

// SNS 수동 인증 처리 폼(JT-806, D-12). 화면은 보조 수단이고 최종 판단은 admin_resolve_social_verification이 한다.
// 다른 운영자가 먼저 처리했으면 REQUEST_NOT_OPEN, 그사이 계정 ID가 바뀌었으면 LINK_CHANGED 문구가 보인다.

const cardClass = "flex flex-col gap-4 rounded-card border border-border bg-surface p-4";
const RPC_CODES = ["NOT_OPERATOR", "REQUEST_NOT_OPEN", "REQUEST_NOT_FOUND", "CODE_EXPIRED", "LINK_CHANGED", "INVALID_REASON"] as const;

function ErrorText({ id, error }: { id: string; error: string | null }) {
  return error ? (
    <p id={id} className="text-body-sm text-danger-600" role="alert">
      {error}
    </p>
  ) : null;
}

/** 승인: 소개란에서 코드를 찾았다는 확인 칸을 체크해야 보낸다 */
export function ApproveVerificationForm({ requestId, code, handle }: { requestId: string; code: string; handle: string }) {
  const t = useTranslations("admin.verifications.approve");
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(RPC_CODES, t("invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmed) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await resolveVerificationAction({ requestId, decision: "approve", confirmed: true });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("done") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className={cardClass}
      data-testid="verification-approve-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="verification-approve-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="verification-approve-title" className="text-title text-ink">
        {t("title")}
      </h2>
      <label className="flex min-h-11 items-start gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="confirmed"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        {t("confirm", { code, handle })}
      </label>
      <ErrorText id={errorId} error={error} />
      <Button type="submit" pending={pending} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}

/** 거절: 사유 코드 하나 */
export function RejectVerificationForm({ requestId }: { requestId: string }) {
  const t = useTranslations("admin.verifications");
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [reason, setReason] = React.useState<VerificationRejectReason | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(RPC_CODES, t("reject.invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason) {
      setError(t("reject.invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await resolveVerificationAction({ requestId, decision: "reject", reason });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("reject.done") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className={cardClass}
      data-testid="verification-reject-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="verification-reject-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="verification-reject-title" className="text-title text-ink">
        {t("reject.title")}
      </h2>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-label text-ink">{t("reject.reason")}</legend>
        {VERIFICATION_REJECT_REASONS.map((option) => (
          <label key={option} className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="radio"
              name="reason"
              value={option}
              checked={reason === option}
              onChange={() => setReason(option)}
              className="size-5 accent-primary"
            />
            {t(`reasons.${option}`)}
          </label>
        ))}
      </fieldset>
      <p className="text-caption text-muted-foreground">{t("reasonHint")}</p>
      <ErrorText id={errorId} error={error} />
      <Button type="submit" variant="secondary" pending={pending} className="self-start">
        {t("reject.submit")}
      </Button>
    </form>
  );
}
