"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { rotateHotelCodeAction } from "@/lib/admin/actions";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

const RPC_CODES = ["NOT_OPERATOR", "HOTEL_NOT_FOUND"] as const;

/** 로비 코드 재발급(JT-809). 되돌릴 수 없으므로 확인 칸을 체크해야 버튼이 켜진다 */
export function RotateHotelCodeForm({ hotelId }: { hotelId: string }) {
  const t = useTranslations("admin.hotels.qr");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const warningId = React.useId();
  const message = useActionError(RPC_CODES, tAdmin("errors.SYSTEM"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmed) return;
    setPending(true);
    setError(null);
    const result = await rotateHotelCodeAction({ hotelId });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    setConfirmed(false);
    toast.show({ message: t("rotated") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-sunken p-4"
      data-testid="rotate-hotel-code-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="rotate-hotel-code-title"
    >
      <h3 id="rotate-hotel-code-title" className="text-label text-ink">
        {t("rotateTitle")}
      </h3>
      <p id={warningId} className="text-body-sm text-ink">
        {t("rotateWarning")}
      </p>
      <label className="flex min-h-11 items-center gap-3 text-body-sm text-ink">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />
        {t("rotateConfirm")}
      </label>
      {error ? (
        <p className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="destructive" pending={pending} disabled={!confirmed} aria-describedby={warningId} className="self-start">
        {t("rotateSubmit")}
      </Button>
    </form>
  );
}
