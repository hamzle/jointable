"use client";

import { BadgeCheck, CircleHelp, Handshake } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import type { TrustKind } from "@/lib/trust/kinds";
import { ICON_PROPS } from "@/components/ui/icon";

/**
 * 신뢰 배지(05 6.4): indigo-100 배경 + indigo-600 글자 + BadgeCheck. "계정 인증"(SNS)과 "본인 인증".
 * 호스트가 둘 다 없으면 "계정 미확인"(D-21, JT-310): 중립 배경 + CircleHelp. 주소만 입력해 연 호스트라는 뜻이다.
 * 운영자가 제휴 장소에 연결한 점포 계정은 "제휴 점포"(D-21j, JT-312b): 제휴 장소 배지와 같은 soju 색 + Handshake.
 * 탭하면 무엇을 확인했는지 설명하는 시트가 열린다. 안전을 보장한다고 말하지 않는다.
 */

const KIND_CLASS: Record<TrustKind, string> = {
  account: "bg-indigo-100 text-indigo-600",
  id: "bg-indigo-100 text-indigo-600",
  store: "bg-soju-100 text-soju-700",
  unverified: "bg-surface-sunken text-muted-foreground",
};

function KindIcon({ kind }: { kind: TrustKind }) {
  if (kind === "unverified") return <CircleHelp {...ICON_PROPS} className="size-4" />;
  if (kind === "store") return <Handshake {...ICON_PROPS} className="size-4" />;
  return <BadgeCheck {...ICON_PROPS} className="size-4" />;
}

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
        <span className={`inline-flex items-center gap-1 rounded-chip px-2 py-0.5 text-caption ${KIND_CLASS[kind]}`}>
          <KindIcon kind={kind} />
          {t(`${kind}.label`)}
        </span>
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title={t(`${kind}.label`)} description={t(`${kind}.explain`)} />
    </>
  );
}
