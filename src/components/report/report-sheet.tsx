"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { submitReportAction } from "@/lib/report/actions";
import { REPORT_DETAIL_MAX, REPORT_REASONS, type ReportReason } from "@/lib/report/schema";

/** 신고 대상: 참가자 행에서 열면 그 사람, ⋯ 메뉴에서 열면 모임 */
export type ReportTarget = { kind: "person"; userId: string; name: string } | { kind: "table"; group: string };

/**
 * 신고 시트(04 S8, JT-602). 사유 7개 중 하나(필수) + 자유 입력(선택, 500자) → "Send report".
 * 사유를 고르기 전에는 보내기가 비활성이다(사유 문구와 연결). 보내면 "Thanks. We'll review this."
 * 차단 제안("Block this person")은 JT-603에서 붙인다.
 */
export function ReportSheet({
  open,
  onOpenChange,
  slotId,
  target,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slotId: string;
  target: ReportTarget;
}) {
  const t = useTranslations("report");
  const tErrors = useTranslations("errors");
  const id = React.useId();
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [detail, setDetail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // 다시 열면 처음부터
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setReason(null);
      setDetail("");
      setSent(false);
      setError(null);
    }
  }

  const ids = { reasonRequired: `${id}-reason-required`, detail: `${id}-detail`, hint: `${id}-hint`, error: `${id}-error` };
  const title = target.kind === "person" ? t("titlePerson", { name: target.name }) : t("titleTable", { group: target.group });

  async function send() {
    if (!reason) return;
    try {
      const result = await submitReportAction({
        reason,
        detail,
        slotId,
        targetUserId: target.kind === "person" ? target.userId : null,
      });
      if (result.kind === "sent") {
        setSent(true);
        setError(null);
      } else {
        setError(tErrors(`rpc.${result.key}`));
      }
    } catch {
      setError(tErrors("rpc.DEFAULT"));
    }
  }

  if (sent) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        footer={
          <Button variant="secondary" offlineSafe className="w-full" onClick={() => onOpenChange(false)}>
            {t("close")}
          </Button>
        }
      >
        <p className="flex items-center gap-2 py-4 text-body text-ink" role="status">
          <CircleCheck {...ICON_PROPS} className="size-5 shrink-0 text-primary" />
          {t("done")}
        </p>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      footer={
        <div className="flex flex-col gap-2">
          {!reason ? (
            <p id={ids.reasonRequired} className="text-caption text-muted-foreground">
              {t("reasonRequired")}
            </p>
          ) : null}
          {error ? (
            <p id={ids.error} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            className="w-full"
            aria-disabled={!reason || undefined}
            aria-describedby={!reason ? ids.reasonRequired : error ? ids.error : undefined}
            onClick={send}
          >
            {t("send")}
          </Button>
        </div>
      }
    >
      <form className="flex flex-col gap-5" noValidate onSubmit={(event) => event.preventDefault()}>
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-label text-ink">{t("reasonLabel")}</legend>
          {REPORT_REASONS.map((value) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink">
              <input
                type="radio"
                name={`${id}-reason`}
                value={value}
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                  setError(null);
                }}
                className="size-5 shrink-0 accent-(--jt-soju-700)"
              />
              {t(`reasons.${value}`)}
            </label>
          ))}
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.detail} className="text-label text-ink">
            {t("detail")}
          </label>
          <textarea
            id={ids.detail}
            rows={3}
            maxLength={REPORT_DETAIL_MAX}
            value={detail}
            onChange={(event) => setDetail(event.target.value)}
            aria-describedby={ids.hint}
            className="min-h-24 rounded-input border border-border bg-surface px-4 py-3 text-body text-ink"
          />
          <p id={ids.hint} className="flex justify-between gap-2 text-caption text-muted-foreground">
            <span>{t("detailHint")}</span>
            <span className="shrink-0 tabular-nums">{t("count", { count: detail.length, max: REPORT_DETAIL_MAX })}</span>
          </p>
        </div>
      </form>
    </BottomSheet>
  );
}
