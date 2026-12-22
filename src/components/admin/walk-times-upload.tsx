"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { previewWalkTimesAction, replaceWalkTimesAction } from "@/lib/admin/actions";
import type { WalkChange, WalkPreview } from "@/lib/admin/walk-times";
import { WALK_CSV_MAX_BYTES, WALK_CSV_MAX_ROWS, WALK_MINUTES_MAX, WALK_MINUTES_MIN } from "@/lib/admin/walk-times-csv";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

// 도보 시간 CSV 올리기(JT-808, D-7): 파일 고르기 → 확인(미리 보기: 오류 줄 또는 추가·변경·삭제) → 저장.
// 저장하면 이 숙소의 도보 시간이 파일 내용으로 바뀐다(파일에 없는 장소는 지워진다). 최종 판단은 서버와 RPC가 한다.

const RPC_CODES = ["NOT_OPERATOR", "HOTEL_NOT_FOUND", "VENUE_NOT_FOUND"] as const;
const linkClass = "inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline";

export function WalkTimesUpload({ hotelId }: { hotelId: string }) {
  const t = useTranslations("admin.hotels.walk");
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const inputId = React.useId();
  const errorId = React.useId();
  const [csv, setCsv] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<WalkPreview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const message = useActionError(RPC_CODES, t("invalid"));

  const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
    setPreview(null);
    setError(null);
    setCsv(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > WALK_CSV_MAX_BYTES) {
      setError(t("fileErrors.too_large", { kb: WALK_CSV_MAX_BYTES / 1000 }));
      return;
    }
    setCsv(await file.text());
  };

  const check = async (event: React.FormEvent) => {
    event.preventDefault();
    if (csv === null) {
      setError(t("chooseFirst"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await previewWalkTimesAction({ hotelId, csv });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    setPreview(result.data);
  };

  const save = async () => {
    if (csv === null) return;
    setPending(true);
    setError(null);
    const result = await replaceWalkTimesAction({ hotelId, csv });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("saved", { count: result.data.total }) });
    setPreview(null);
    setCsv(null);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      <a href={`/api/admin/hotels/${hotelId}/walk-times`} download className={linkClass} data-testid="walk-times-template">
        {t("download")}
      </a>
      <p className="text-body-sm text-muted-foreground">
        {t("howTo", { min: WALK_MINUTES_MIN, max: WALK_MINUTES_MAX, rows: WALK_CSV_MAX_ROWS })}
      </p>
      <form
        onSubmit={(event) => void check(event)}
        noValidate
        className="flex flex-col gap-3"
        data-testid="walk-times-form"
        data-hydrated={hydrated || undefined}
        aria-describedby={error ? errorId : undefined}
      >
        <label htmlFor={inputId} className="text-label text-ink">
          {t("file")}
        </label>
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => void choose(event)}
          className="min-h-11 text-body-sm text-ink file:mr-3 file:min-h-11 file:rounded-input file:border-[1.5px] file:border-primary file:bg-surface file:px-4 file:text-label file:text-soju-700"
        />
        {error ? (
          <p id={errorId} className="text-body-sm text-danger-600" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="secondary" pending={pending && preview === null} className="self-start">
          {t("check")}
        </Button>
      </form>

      {preview ? <PreviewView preview={preview} pending={pending} onSave={() => void save()} /> : null}
    </div>
  );
}

function PreviewView({ preview, pending, onSave }: { preview: WalkPreview; pending: boolean; onSave: () => void }) {
  const t = useTranslations("admin.hotels.walk");

  if (preview.kind === "file_error") {
    return (
      <p className="text-body text-danger-600" role="alert" data-testid="walk-times-file-error">
        {t(`fileErrors.${preview.error}`, { kb: WALK_CSV_MAX_BYTES / 1000, rows: WALK_CSV_MAX_ROWS })}
      </p>
    );
  }
  if (preview.kind === "line_errors") {
    return (
      <div className="flex flex-col gap-2" role="alert" data-testid="walk-times-line-errors">
        <p className="text-body text-danger-600">{t("lineErrorsTitle", { count: preview.errors.length })}</p>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body-sm text-ink">
          {preview.errors.map((e) => (
            <li key={`${e.line}-${e.code}`}>{t("lineError", { line: e.line, reason: t(`lineErrors.${e.code}`, { min: WALK_MINUTES_MIN, max: WALK_MINUTES_MAX }) })}</li>
          ))}
        </ul>
      </div>
    );
  }

  const nothing = preview.added.length + preview.updated.length + preview.removed.length === 0;
  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface-sunken p-4" data-testid="walk-times-preview">
      <h3 className="text-label text-ink">{t("previewTitle")}</h3>
      <p className="text-body text-ink" data-testid="walk-times-summary">
        {t("summary", { added: preview.added.length, updated: preview.updated.length, removed: preview.removed.length, unchanged: preview.unchanged })}
      </p>
      <ChangeList title={t("added")} items={preview.added} testId="walk-times-added" />
      <ChangeList title={t("updated")} items={preview.updated} testId="walk-times-updated" />
      <ChangeList title={t("removed")} items={preview.removed} testId="walk-times-removed" />
      {preview.removed.length > 0 ? <p className="text-body-sm text-ink">{t("removeNote")}</p> : null}
      {nothing ? (
        <p className="text-body-sm text-muted-foreground">{t("nothing")}</p>
      ) : (
        <Button pending={pending} className="self-start" onClick={onSave}>
          {t("save", { count: preview.total })}
        </Button>
      )}
    </div>
  );
}

function ChangeList({ title, items, testId }: { title: string; items: WalkChange[]; testId: string }) {
  const t = useTranslations("admin.hotels.walk");
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <h4 className="text-label text-ink">{title}</h4>
      <ul className="flex flex-col gap-1 text-body-sm text-ink">
        {items.map((item) => (
          <li key={item.venueId} data-venue-id={item.venueId}>
            {item.before !== null && item.after !== null
              ? t("changeUpdated", { name: item.name, before: item.before, after: item.after })
              : item.after !== null
                ? t("changeAdded", { name: item.name, after: item.after })
                : t("changeRemoved", { name: item.name, before: item.before ?? 0 })}
          </li>
        ))}
      </ul>
    </div>
  );
}
