"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setUserSuspensionAction } from "@/lib/admin/actions";
import { Link, useRouter } from "@/lib/i18n/navigation";

const RPC_MESSAGE_CODES = [
  "INVALID_INPUT",
  "NOT_OPERATOR",
  "CANNOT_SUSPEND_SELF",
  "USER_NOT_FOUND",
  "ALREADY_SUSPENDED",
  "NOT_SUSPENDED",
  "ACCOUNT_DELETED",
] as const;
type RpcMessageCode = (typeof RPC_MESSAGE_CODES)[number];
const isRpcMessageCode = (code: string): code is RpcMessageCode => (RPC_MESSAGE_CODES as readonly string[]).includes(code);

/**
 * 정지·해제 폼(JT-803). 사유는 필수다. 정지하면 시작 전 모임에서 빠진다는 것을 미리 알린다.
 * 같은 상태로 다시 보내면(다른 운영자가 먼저 처리) ALREADY_SUSPENDED·NOT_SUSPENDED로 막힌다.
 */
export function SuspensionForm({
  userId,
  suspended,
  upcomingCount,
  reportId,
  isSelf,
  noteMax,
}: {
  userId: string;
  suspended: boolean;
  upcomingCount: number;
  reportId: string | undefined;
  isSelf: boolean;
  noteMax: number;
}) {
  const t = useTranslations("admin.users.form");
  const tErrors = useTranslations("errors");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const hintId = React.useId();
  const effectId = React.useId();
  const suspend = !suspended;
  const blocked = suspend && isSelf;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await setUserSuspensionAction({ userId, suspend, note, reportId: suspend ? reportId : undefined });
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
    toast.show({
      message: result.data.suspended ? t("doneSuspend", { left: result.data.leftTables }) : t("doneUnsuspend"),
    });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-4 self-start rounded-card border border-border bg-surface p-4"
      data-testid="suspension-form"
      data-mode={suspend ? "suspend" : "unsuspend"}
    >
      <h2 className="text-title text-ink">{suspend ? t("suspendTitle") : t("unsuspendTitle")}</h2>
      {suspend && reportId ? (
        <p className="text-body-sm text-ink">
          {t("linkedReport")}:{" "}
          <Link href={`/admin/reports/${reportId}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
            {reportId.slice(0, 8)}
          </Link>
        </p>
      ) : null}
      <p id={effectId} className="text-body-sm text-ink" data-testid="suspension-effect">
        {blocked ? t("selfHint") : suspend ? t("suspendWarning", { count: upcomingCount }) : t("unsuspendHint")}
      </p>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("noteLabel")}</span>
        <textarea
          name="note"
          rows={4}
          required
          maxLength={noteMax}
          value={note}
          disabled={blocked}
          onChange={(event) => setNote(event.target.value)}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          className="rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink"
        />
        <span id={hintId} className="text-caption text-muted-foreground">
          {t("noteHint")} {t("noteCount", { count: note.length, max: noteMax })}
        </span>
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant={suspend ? "destructive" : "primary"}
        pending={pending}
        disabled={blocked || note.trim().length === 0}
        aria-describedby={effectId}
      >
        {suspend ? t("submitSuspend") : t("submitUnsuspend")}
      </Button>
    </form>
  );
}
