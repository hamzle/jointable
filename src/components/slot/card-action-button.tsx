"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { joinSlotAction } from "@/lib/slot/actions";
import { cardAction, isDisabledAction, type Booking, type CardActionSlot, type FeedViewer } from "@/lib/slot/card-action";
import { SwapDialog } from "./swap-dialog";

/**
 * 카드 행동 버튼(04 S2 표). 문구·활성 여부·동작은 cardAction()이 정하고, 비활성이면 사유 한 줄을 함께 보인다.
 * 버튼은 aria-disabled로 포커스를 유지하고 사유를 aria-describedby로 읽힌다. 최종 판단은 RPC가 한다.
 */
export function CardActionButton({
  slot,
  group,
  viewer,
  variant = "secondary",
}: {
  slot: CardActionSlot;
  group: string;
  viewer: FeedViewer;
  /** 카드는 Secondary, 상세 하단 고정 버튼은 Primary(04 S2·S3) */
  variant?: "primary" | "secondary";
}) {
  const t = useTranslations("slotCard.action");
  const tErrors = useTranslations("errors");
  const signIn = useSignInPrompt();
  const toast = useToast();
  const router = useRouter();
  const [swap, setSwap] = React.useState<{ open: boolean; booking: Booking | null }>({ open: false, booking: null });

  const action = cardAction(slot, viewer);
  const disabled = isDisabledAction(action);
  const reasonId = `slot-${slot.id}-action-reason`;

  const label = (() => {
    switch (action.kind) {
      case "join":
      case "signIn":
        return t("join", { group });
      case "swap":
        return t("swap");
      case "full":
        return t("full", { group });
      case "womenOnly":
        return t("womenOnly", { group });
      case "joined":
        return t("joined");
    }
  })();

  const reason = (() => {
    switch (action.kind) {
      case "full":
        return t("fullReason");
      case "womenOnly":
        return t("womenOnlyReason", { group });
      case "joined":
        return action.hosting ? t("hostingReason", { group }) : t("joinedReason", { group });
      case "swap":
        return t("swapReason", { title: action.conflict.title });
      default:
        return null;
    }
  })();

  const onClick = async () => {
    switch (action.kind) {
      case "signIn":
        signIn.open({ kind: "join", slotId: slot.id });
        return;
      case "swap":
        setSwap({ open: true, booking: action.conflict });
        return;
      case "join": {
        const result = await joinSlotAction(slot.id);
        if (result.kind === "joined") {
          router.refresh();
        } else if (result.kind === "conflict") {
          // 사전 감지가 놓친 겹침도 서버 결과로 같은 대화상자를 연다(UI 판단은 보조)
          const booking =
            viewer.kind === "signedIn" ? (viewer.bookings.find((b) => b.slotId === result.conflictSlotId) ?? null) : null;
          setSwap({ open: true, booking });
        } else {
          const { message } = result;
          toast.show({
            tone: "error",
            message: message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"),
          });
        }
        return;
      }
      default:
        return;
    }
  };

  return (
    <div className="flex flex-col gap-1.5" data-action={action.kind}>
      <Button
        variant={variant}
        className="w-full"
        aria-disabled={disabled || undefined}
        aria-describedby={reason ? reasonId : undefined}
        // 비로그인은 로그인 시트만 연다(네트워크 불필요)
        offlineSafe={action.kind === "signIn"}
        onClick={disabled ? undefined : onClick}
      >
        {label}
      </Button>
      {reason ? (
        <p id={reasonId} className="text-caption text-muted-foreground">
          {reason}
        </p>
      ) : null}
      {/* 항상 마운트해 두고 open만 바꾼다. 열린 채로 처음 마운트하면 개발 모드의 이중 effect가
          BottomSheet의 뒤로가기 기록을 되돌리며 바로 닫는다 */}
      <SwapDialog
        open={swap.open}
        onOpenChange={(open) => setSwap((current) => ({ ...current, open }))}
        group={group}
        booking={swap.booking}
      />
    </div>
  );
}
