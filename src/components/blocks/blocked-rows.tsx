"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { unblockUserAction } from "@/lib/block/actions";
import { useRouter } from "@/lib/i18n/navigation";

export type BlockedRow = { userId: string; name: string; blockedOn: string };

/**
 * 차단한 사람 목록과 "Unblock"(04 S8, JT-603). 해제는 Server Action(본인 blocker_id 행 delete).
 * 성공하면 토스트로 알리고 목록을 다시 조회한다. 실패는 그 행 아래 기본 오류 문구.
 */
export function BlockedRows({ rows }: { rows: BlockedRow[] }) {
  const t = useTranslations("blocks");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [, startTransition] = React.useTransition();

  async function unblock(row: BlockedRow) {
    if (pending) return;
    setPending(row.userId);
    setFailed(null);
    try {
      const result = await unblockUserAction(row.userId);
      if (result.kind === "done") {
        toast.show({ message: t("unblocked", { name: row.name }) });
        startTransition(() => router.refresh());
      } else {
        setFailed(row.userId);
      }
    } catch {
      setFailed(row.userId);
    } finally {
      setPending(null);
    }
  }

  return (
    <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface" data-testid="blocked-list">
      {rows.map((row) => {
        const errorId = `blocked-error-${row.userId}`;
        return (
          <li key={row.userId} className="flex flex-col gap-1 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-body text-ink">{row.name}</span>
                <span className="text-caption text-muted-foreground">{row.blockedOn}</span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="ml-auto"
                aria-label={t("unblockLabel", { name: row.name })}
                aria-disabled={pending === row.userId || undefined}
                aria-describedby={failed === row.userId ? errorId : undefined}
                onClick={() => unblock(row)}
              >
                {t("unblock")}
              </Button>
            </div>
            {failed === row.userId ? (
              <p id={errorId} role="alert" className="text-caption text-destructive">
                {tErrors("rpc.DEFAULT")}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
