"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { deleteAccountAction } from "@/lib/account/actions";
import { createClient } from "@/lib/supabase/client";

/**
 * 탈퇴(04 S10, 01 BR-14). Me 맨 아래 "Delete account" → 확인 시트(지워지는 것, 남는 것, 모임 처리 안내 + 확인 체크)
 * → 서버 흐름(delete_account + Auth soft delete). 끝나면 이 브라우저의 세션을 지우고 완료 안내를 보인 뒤
 * 첫 화면을 새로 연다(남은 화면 상태를 모두 버린다).
 * 정지된 계정은 서버가 ACCOUNT_SUSPENDED로 막고, 고객지원 링크가 있으면 함께 보인다.
 */
export function DeleteAccount({ supportHref }: { supportHref: string | null }) {
  const t = useTranslations("me.delete");
  const tErrors = useTranslations("errors");
  const [open, setOpen] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<"ACCOUNT_SUSPENDED" | "DEFAULT" | null>(null);
  const [done, setDone] = React.useState(false);
  const reasonId = React.useId();
  const errorId = React.useId();

  function leave() {
    window.location.replace("/");
  }

  function onOpenChange(next: boolean) {
    if (done) {
      leave();
      return;
    }
    setOpen(next);
    if (!next) {
      setConfirmed(false);
      setError(null);
    }
  }

  async function submit() {
    if (!confirmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await deleteAccountAction();
      if (result.kind === "deleted") {
        // 서버에서 Auth 사용자를 지웠으므로 이 브라우저의 세션 쿠키만 지운다(네트워크 호출 없음)
        await createClient().auth.signOut({ scope: "local" });
        setDone(true);
        return;
      }
      if (result.key === "AUTH_REQUIRED") {
        leave();
        return;
      }
      setError(result.key);
    } catch {
      setError("DEFAULT");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="quiet" className="self-center text-destructive" offlineSafe onClick={() => setOpen(true)}>
        {t("open")}
      </Button>
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={done ? t("doneTitle") : t("title")}
        footer={
          done ? (
            <Button className="w-full" offlineSafe onClick={leave}>
              {t("ok")}
            </Button>
          ) : (
            <div className="flex flex-col gap-2">
              {!confirmed ? (
                <p id={reasonId} className="text-caption text-muted-foreground">
                  {t("reason")}
                </p>
              ) : null}
              {error ? (
                <p id={errorId} role="alert" className="text-caption text-destructive">
                  {error === "ACCOUNT_SUSPENDED" ? tErrors("rpc.ACCOUNT_SUSPENDED") : t("error")}{" "}
                  {error === "ACCOUNT_SUSPENDED" && supportHref ? (
                    <a href={supportHref} className="text-indigo-600 underline underline-offset-4">
                      {t("support")}
                    </a>
                  ) : null}
                </p>
              ) : null}
              <Button
                variant="destructive"
                className="w-full"
                aria-disabled={!confirmed || undefined}
                aria-busy={busy || undefined}
                aria-describedby={!confirmed ? reasonId : error ? errorId : undefined}
                onClick={submit}
                data-testid="delete-account-confirm"
              >
                {t("submit")}
              </Button>
              <Button variant="secondary" offlineSafe className="w-full" onClick={() => onOpenChange(false)}>
                {t("keep")}
              </Button>
            </div>
          )
        }
      >
        {done ? (
          <p className="text-body text-ink" data-testid="delete-account-done">
            {t("doneBody")}
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-body text-ink" data-testid="delete-account-sheet">
            <ul className="flex list-disc flex-col gap-2 pl-5">
              <li>{t("removed")}</li>
              <li>{t("tables")}</li>
              <li>{t("kept")}</li>
              <li>{t("again")}</li>
            </ul>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="size-5 shrink-0 accent-(--jt-soju-700)"
              />
              {t("confirm")}
            </label>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
