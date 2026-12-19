"use client";

import { CircleCheck, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { RATINGS, REVIEW_TAGS, reviewItemsSchema, toReviewItems, type ReviewTag } from "@/lib/review/schema";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { submitReview } from "@/lib/rpc/user";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export type ReviewTarget = { userId: string; name: string; host: boolean };

/**
 * 리뷰 시트(04 S5, JT-604): "How was your table?" 함께 체크인한 사람마다 별점(필수) + 태그(선택).
 * 별점을 주지 않은 사람은 건너뛴 것이고, 기한(종료 후 7일) 안에 나중에 평가할 수 있다.
 * 평가는 작성자만 본다. 저장·매너 점수 반영은 submit_review가 한 트랜잭션으로 한다.
 */
export function ReviewSheet({
  open,
  onOpenChange,
  slotId,
  group,
  targets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slotId: string;
  group: string;
  targets: ReviewTarget[];
}) {
  const t = useTranslations("review");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const id = React.useId();
  const [ratings, setRatings] = React.useState<Record<string, number | undefined>>({});
  const [tags, setTags] = React.useState<Record<string, ReviewTag[] | undefined>>({});
  const [sentCount, setSentCount] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);

  // 다시 열면 처음부터
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setRatings({});
      setTags({});
      setSentCount(null);
      setError(null);
    }
  }

  const items = toReviewItems(targets, ratings, tags);
  const ids = { nothing: `${id}-nothing`, error: `${id}-error` };
  const title = t("title", { group });

  function close() {
    onOpenChange(false);
    if (sentCount !== null) router.refresh();
  }

  async function send() {
    const parsed = reviewItemsSchema.safeParse(items);
    if (!parsed.success || sending) return;
    setSending(true);
    try {
      const outcome = await submitReview(createClient(), { p_slot_id: slotId, p_reviews: parsed.data });
      if (outcome.ok) {
        setError(null);
        setSentCount(outcome.data.count);
        return;
      }
      const message = rpcErrorMessage(outcome, locale);
      setError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
    } finally {
      setSending(false);
    }
  }

  if (sentCount !== null) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
        title={title}
        footer={
          <Button variant="secondary" offlineSafe className="w-full" onClick={close}>
            {t("done")}
          </Button>
        }
      >
        <p className="flex items-center gap-2 py-4 text-body text-ink" role="status">
          <CircleCheck {...ICON_PROPS} className="size-5 shrink-0 text-primary" />
          {t("sent", { count: sentCount })}
        </p>
      </BottomSheet>
    );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={t("intro")}
      footer={
        <div className="flex flex-col gap-2">
          {!items.length ? (
            <p id={ids.nothing} className="text-caption text-muted-foreground">
              {t("nothing")}
            </p>
          ) : null}
          {error ? (
            <p id={ids.error} role="alert" className="text-caption text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            className="w-full"
            aria-disabled={!items.length || sending || undefined}
            aria-describedby={!items.length ? ids.nothing : error ? ids.error : undefined}
            onClick={send}
          >
            {t("send")}
          </Button>
          <Button variant="secondary" offlineSafe className="w-full" onClick={() => onOpenChange(false)}>
            {t("later")}
          </Button>
        </div>
      }
    >
      <ul className="flex flex-col divide-y divide-border">
        {targets.map((target) => {
          const rating = ratings[target.userId];
          return (
            <li key={target.userId} className="flex flex-col gap-3 py-4" data-testid="review-target">
              <div className="flex items-center gap-2">
                <span className="text-body text-ink">{target.name}</span>
                {target.host ? (
                  <span className="rounded-chip bg-surface-sunken px-2.5 py-0.5 text-caption text-ink">{t("host")}</span>
                ) : null}
                {rating ? (
                  <Button
                    variant="quiet"
                    size="sm"
                    className="ml-auto"
                    offlineSafe
                    onClick={() => {
                      setRatings((r) => ({ ...r, [target.userId]: undefined }));
                      setTags((x) => ({ ...x, [target.userId]: undefined }));
                    }}
                  >
                    {t("clear", { name: target.name })}
                  </Button>
                ) : null}
              </div>
              <StarRating
                name={`${id}-${target.userId}`}
                label={t("rating", { name: target.name })}
                value={rating}
                starLabel={(count) => t("stars", { count })}
                onChange={(value) => {
                  setRatings((r) => ({ ...r, [target.userId]: value }));
                  setError(null);
                }}
              />
              {rating ? (
                <FilterChips
                  className="flex-wrap"
                  label={`${t("tagsLabel")} ${target.name}`}
                  options={REVIEW_TAGS.map((value) => ({ value, label: t(`tags.${value}`) }))}
                  selected={tags[target.userId] ?? []}
                  onToggle={(value) =>
                    setTags((x) => {
                      const current = x[target.userId] ?? [];
                      const tag = value as ReviewTag;
                      return {
                        ...x,
                        [target.userId]: current.includes(tag) ? current.filter((v) => v !== tag) : [...current, tag],
                      };
                    })
                  }
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="pb-2 text-caption text-muted-foreground">{t("reportHint")}</p>
    </BottomSheet>
  );
}

/** 별점 1~5: 기본 라디오(화살표 키로 이동), 고른 값까지 별을 채운다. 터치 영역 44px */
function StarRating({
  name,
  label,
  value,
  starLabel,
  onChange,
}: {
  name: string;
  label: string;
  value: number | undefined;
  starLabel: (count: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <fieldset className="flex gap-1">
      <legend className="sr-only">{label}</legend>
      {RATINGS.map((n) => (
        <label
          key={n}
          className="relative inline-flex size-11 cursor-pointer items-center justify-center rounded-chip has-focus-visible:ring-2 has-focus-visible:ring-ring"
        >
          <input
            type="radio"
            name={name}
            value={n}
            checked={value === n}
            onChange={() => onChange(n)}
            aria-label={starLabel(n)}
            className="sr-only"
          />
          <Star
            {...ICON_PROPS}
            aria-hidden
            className={cn("size-7", value && n <= value ? "fill-ember-400 text-ember-text" : "text-muted-foreground")}
          />
        </label>
      ))}
    </fieldset>
  );
}
