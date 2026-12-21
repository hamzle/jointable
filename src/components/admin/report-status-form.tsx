"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setReportStatusAction } from "@/lib/admin/actions";
import type { ReportStatus } from "@/lib/admin/reports";
import { useRouter } from "@/lib/i18n/navigation";

type Target = Exclude<ReportStatus, "new">;

/**
 * 신고 상태 바꾸기(JT-802). 고를 수 있는 상태는 현재 상태에서 갈 수 있는 것만 보여 준다(최종 판단은 DB).
 * 화면에서 본 상태(current)를 함께 보내, 그사이 다른 운영자가 바꿨으면 REPORT_STALE로 막힌다.
 */
export function ReportStatusForm({
  reportId,
  current,
  options,
  note: initialNote,
  noteMax,
}: {
  reportId: string;
  current: ReportStatus;
  options: ReportStatus[];
  note: string;
  noteMax: number;
}) {
  const t = useTranslations("admin.reports");
  const tErrors = useTranslations("errors");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const targets = options.filter((s): s is Target => s !== "new");
  const [status, setStatus] = React.useState<Target | null>(targets[0] ?? null);
  const [note, setNote] = React.useState(initialNote);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const hintId = React.useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!status) return;
    setPending(true);
    setError(null);
    const result = await setReportStatusAction({ reportId, expected: current, status, note });
    setPending(false);
    if (!result.ok) {
      const code = result.code;
      setError(
        code === "FORBIDDEN" || code === "SYSTEM"
          ? tAdmin(`errors.${code}`)
          : code === "REPORT_NOT_FOUND" || code === "REPORT_STALE" || code === "INVALID_TRANSITION" || code === "INVALID_INPUT" || code === "NOT_OPERATOR"
            ? tErrors(`rpc.${code}`)
            : tErrors("rpc.DEFAULT"),
      );
      return;
    }
    toast.show({ message: t("form.saved", { status: t(`status.${result.data.status}`) }) });
    router.refresh();
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4" data-testid="report-status-form">
      <h2 className="text-title text-ink">{t("form.title")}</h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-label text-ink">{t("form.statusLabel")}</legend>
        {targets.map((option) => (
          <label key={option} className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="radio"
              name="status"
              value={option}
              checked={status === option}
              onChange={() => setStatus(option)}
              className="size-5 accent-primary"
            />
            {t(`status.${option}`)}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("form.noteLabel")}</span>
        <textarea
          name="note"
          rows={4}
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
      <Button type="submit" pending={pending} disabled={!status}>
        {t("form.submit")}
      </Button>
    </form>
  );
}
