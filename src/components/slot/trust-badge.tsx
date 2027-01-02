"use client";

import { BadgeCheck, CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { ICON_PROPS } from "@/components/ui/icon";

/**
 * 신뢰 배지(05 6.4): indigo-100 배경 + indigo-600 글자 + BadgeCheck. "계정 인증"(SNS)과 "본인 인증".
 * 호스트가 둘 다 없으면 "계정 미확인"(D-21, JT-310): 중립 배경 + CircleHelp. 주소만 입력해 연 호스트라는 뜻이다.
 * 탭하면 무엇을 확인했는지 설명하는 시트가 열린다. 안전을 보장한다고 말하지 않는다.
 */
export type TrustKind = "account" | "id" | "unverified";

export function TrustBadge({ kind }: { kind: TrustKind }) {
  const t = useTranslations("badges.trust");
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <button
        type="button"
        data-slot="trust-badge"
        data-kind={kind}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex min-h-11 items-center"
      >
        <span
          className={
            kind === "unverified"
              ? "inline-flex items-center gap-1 rounded-chip bg-surface-sunken px-2 py-0.5 text-caption text-muted-foreground"
              : "inline-flex items-center gap-1 rounded-chip bg-indigo-100 px-2 py-0.5 text-caption text-indigo-600"
          }
        >
          {kind === "unverified" ? <CircleHelp {...ICON_PROPS} className="size-4" /> : <BadgeCheck {...ICON_PROPS} className="size-4" />}
          {t(`${kind}.label`)}
        </span>
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={t(`${kind}.label`)} description={t(`${kind}.explain`)} />
    </>
  );
}
