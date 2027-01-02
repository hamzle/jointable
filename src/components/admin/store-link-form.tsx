"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { linkStoreAction, unlinkStoreAction } from "@/lib/admin/actions";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

const LINK_CODES = ["NOT_OPERATOR", "STORE_NOT_FOUND", "STORE_ALREADY_LINKED", "VENUE_NOT_FOUND", "VENUE_ALREADY_LINKED", "STORE_HAS_TABLES"] as const;
const UNLINK_CODES = ["NOT_OPERATOR", "STORE_NOT_FOUND", "STORE_NOT_LINKED"] as const;

const SELECT_CLASS = "min-h-11 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink";

/** 점포를 제휴 장소에 연결(JT-312b, D-21i~k). 고를 수 있는 곳은 활성이고 다른 점포에 연결되지 않은 제휴 장소 */
export function StoreLinkForm({ userId, options }: { userId: string; options: { id: string; label: string }[] }) {
  const t = useTranslations("admin.stores");
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [venueId, setVenueId] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const bodyId = React.useId();
  const message = useActionError(LINK_CODES, t("invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!venueId) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await linkStoreAction({ userId, venueId });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("linked") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      data-testid="store-link-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="store-link-title"
    >
      <h2 id="store-link-title" className="text-title text-ink">
        {t("linkTitle")}
      </h2>
      <p id={bodyId} className="text-body-sm text-muted-foreground">
        {t("linkBody")}
      </p>
      {options.length === 0 ? (
        <p className="text-body-sm text-ink">{t("noOptions")}</p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-label text-ink">
            {t("venue")}
            <select value={venueId} onChange={(event) => setVenueId(event.target.value)} className={SELECT_CLASS} aria-describedby={bodyId}>
              <option value="">{t("venuePlaceholder")}</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {error ? (
            <p className="text-body-sm text-danger-600" role="alert">
              {error}
            </p>
          ) : null}
          <Button type="submit" pending={pending} className="self-start">
            {t("linkSubmit")}
          </Button>
        </>
      )}
    </form>
  );
}

/** 연결 해제(JT-312b). 배지가 없어지므로 확인 칸을 체크해야 버튼이 켜진다 */
export function StoreUnlinkForm({ userId }: { userId: string }) {
  const t = useTranslations("admin.stores");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const bodyId = React.useId();
  const message = useActionError(UNLINK_CODES, tAdmin("errors.SYSTEM"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmed) return;
    setPending(true);
    setError(null);
    const result = await unlinkStoreAction({ userId });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    setConfirmed(false);
    toast.show({ message: t("unlinked") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-sunken p-4"
      data-testid="store-unlink-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="store-unlink-title"
    >
      <h2 id="store-unlink-title" className="text-title text-ink">
        {t("unlinkTitle")}
      </h2>
      <p id={bodyId} className="text-body-sm text-ink">
        {t("unlinkBody")}
      </p>
      <label className="flex min-h-11 items-center gap-3 text-body-sm text-ink">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />
        {t("unlinkConfirm")}
      </label>
      {error ? (
        <p className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="destructive" pending={pending} disabled={!confirmed} aria-describedby={bodyId} className="self-start">
        {t("unlinkSubmit")}
      </Button>
    </form>
  );
}
