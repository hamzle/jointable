"use client";

import { Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { ReportSheet } from "@/components/report/report-sheet";
import { ICON_PROPS } from "@/components/ui/icon";

/** 참가자 행의 신고 버튼(04 S3·S8, JT-602). 로그인 사용자에게만, 본인 행에는 보이지 않는다. 신고 뒤 차단 제안(JT-603) */
export function MemberReport({
  slotId,
  userId,
  name,
  group,
}: {
  slotId: string;
  userId: string;
  name: string;
  group: string;
}) {
  const t = useTranslations("report");
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={t("rowAction", { name })}
        onClick={() => setOpen(true)}
        className="ml-auto inline-flex size-11 items-center justify-center rounded-chip text-muted-foreground hover:bg-muted"
      >
        <Flag {...ICON_PROPS} className="size-4" />
      </button>
      <ReportSheet open={open} onOpenChange={setOpen} slotId={slotId} target={{ kind: "person", userId, name, group }} />
    </>
  );
}
