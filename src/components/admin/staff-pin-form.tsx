"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setStaffPinAction } from "@/lib/admin/actions";
import { STAFF_PIN_LENGTH, staffPin } from "@/lib/admin/venue-fields";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

const RPC_CODES = ["NOT_OPERATOR", "VENUE_NOT_FOUND"] as const;

/**
 * 직원 PIN 설정(JT-807). 저장된 PIN은 다시 보여 주지 않고 새로 설정만 한다.
 * 입력값은 저장 후 바로 지운다. 서버가 scrypt 해시만 저장한다.
 */
export function StaffPinForm({ venueId, pinSet }: { venueId: string; pinSet: boolean }) {
  const t = useTranslations("admin.venues.pin");
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [pin, setPin] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const hintId = React.useId();
  const errorId = React.useId();
  const message = useActionError(RPC_CODES, t("invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!staffPin.safeParse(pin).success) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await setStaffPinAction({ venueId, pin });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    setPin("");
    toast.show({ message: t("done") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      data-testid="staff-pin-form"
      data-hydrated={hydrated || undefined}
      data-pin-set={pinSet ? "true" : "false"}
      aria-labelledby="staff-pin-title"
    >
      <h2 id="staff-pin-title" className="text-title text-ink">
        {t("title")}
      </h2>
      <p className="text-body-sm text-ink">{pinSet ? t("set") : t("notSet")}</p>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("label")}</span>
        <input
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]*"
          maxLength={STAFF_PIN_LENGTH}
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          aria-invalid={error ? true : undefined}
          className="min-h-11 w-40 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink tabular-nums"
        />
        <span id={hintId} className="text-caption text-muted-foreground">
          {t("hint")}
        </span>
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" pending={pending} disabled={pin.length !== STAFF_PIN_LENGTH} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}
