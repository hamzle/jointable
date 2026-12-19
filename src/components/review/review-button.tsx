"use client";

import { Star } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { ReviewSheet, type ReviewTarget } from "./review-sheet";

/** 지난 모임 행의 "Rate people"(04 S5, JT-604). 기한 안에 아직 평가하지 않은 사람이 있을 때만 보인다 */
export function ReviewButton({
  slotId,
  title,
  group,
  targets,
}: {
  slotId: string;
  title: string;
  group: string;
  targets: ReviewTarget[];
}) {
  const t = useTranslations("review");
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" aria-label={t("openLabel", { title })} onClick={() => setOpen(true)}>
        <Star {...ICON_PROPS} className="size-4" />
        {t("open")}
      </Button>
      <ReviewSheet open={open} onOpenChange={setOpen} slotId={slotId} group={group} targets={targets} />
    </>
  );
}
