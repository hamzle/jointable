"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cancelSlotAction } from "@/lib/admin/actions";
import type { CancelReason } from "@/lib/admin/tables";
import { Link, useRouter } from "@/lib/i18n/navigation";

const RPC_MESSAGE_CODES = ["INVALID_INPUT", "NOT_OPERATOR", "SLOT_NOT_FOUND", "SLOT_CLOSED"] as const;
type RpcMessageCode = (typeof RPC_MESSAGE_CODES)[number];
const isRpcMessageCode = (code: string): code is RpcMessageCode => (RPC_MESSAGE_CODES as readonly string[]).includes(code);

/**
 * 강제 취소 폼(JT-804). 사유 코드와 메모는 필수다. 몇 명에게 알림이 가는지 미리 알린다.
 * 그사이 끝났거나 다른 운영자가 먼저 취소했으면 SLOT_CLOSED로 막힌다.
 */
export function CancelSlotForm({
  slotId,
  cancellable,
  activeCount,
  reportId,
  reasons,
  noteMax,
}: {
  slotId: string;
  cancellable: boolean;
  activeCount: number;
  reportId: string | undefined;
  reasons: CancelReason[];
  noteMax: number;
}) {
  const t = useTranslations("admin.tables");
  const tErrors = useTranslations("errors");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = React.useState<CancelReason | null>(null);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const hintId = React.useId();
  const effectId = React.useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason) return;
    setPending(true);
    setError(null);
    const result = await cancelSlotAction({ slotId, reason, note, reportId });
    setPending(false);
    if (!result.ok) {
      const code = result.code;
      setError(
        code === "FORBIDDEN" || code === "SYSTEM"
          ? tAdmin(`errors.${code}`)
          : isRpcMessageCode(code)
            ? tErrors(`rpc.${code}`)
            : tErrors("rpc.DEFAULT"),
      );
      return;
    }
    toast.show({ message: t("form.done", { count: result.data.notified }) });
    router.refresh();
  };

  if (!cancellable) {
    return (
      <div className="flex flex-col gap-2 self-start rounded-card border border-border bg-surface p-4" data-testid="cancel-slot-form" data-mode="closed">
        <h2 className="text-title text-ink">{t("form.title")}</h2>
        <p className="text-body-sm text-muted-foreground">{t("form.closed")}</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-4 self-start rounded-card border border-border bg-surface p-4"
      data-testid="cancel-slot-form"
      data-mode="cancel"
    >
      <h2 className="text-title text-ink">{t("form.title")}</h2>
      {reportId ? (
        <p className="text-body-sm text-ink">
          {t("form.linkedReport")}:{" "}
          <Link href={`/admin/reports/${reportId}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
            {reportId.slice(0, 8)}
          </Link>
        </p>
      ) : null}
      <p id={effectId} className="text-body-sm text-ink" data-testid="cancel-effect">
        {t("form.warning", { count: activeCount })}
      </p>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-label text-ink">{t("form.reasonLabel")}</legend>
        {reasons.map((option) => (
          <label key={option} className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="radio"
              name="reason"
              value={option}
              required
              checked={reason === option}
              onChange={() => setReason(option)}
              className="size-5 accent-primary"
            />
            {t(`reasons.${option}`)}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("form.noteLabel")}</span>
        <textarea
          name="note"
          rows={4}
          required
          maxLength={noteMax}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          className="rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink"
        />
        <span id={hintId} className="text-caption text-muted-foreground">
          {t("form.noteHint")} {t("form.noteCount", { count: note.length, max: noteMax })}
        </span>
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="destructive"
        pending={pending}
        disabled={!reason || note.trim().length === 0}
        aria-describedby={effectId}
      >
        {t("form.submit")}
      </Button>
    </form>
  );
}
