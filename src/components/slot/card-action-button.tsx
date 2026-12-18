"use client";

import { useTranslations } from "next-intl";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import {
  cardAction,
  isDisabledAction,
  type CardActionSlot,
  type FeedViewer,
} from "@/lib/slot/card-action";
import { useJoinFlow, type JoinOptions } from "./join-flow";

/**
 * 카드 행동 버튼(04 S2 표). 문구·활성 여부·동작은 cardAction()이 정하고, 비활성이면 사유 한 줄을 함께 보인다.
 * 버튼은 aria-disabled로 포커스를 유지하고 사유를 aria-describedby로 읽힌다. 최종 판단은 RPC가 한다.
 */
export function CardActionButton({
  slot,
  group,
  viewer,
  variant = "secondary",
  joinOptions,
}: {
  slot: CardActionSlot;
  group: string;
  viewer: FeedViewer;
  /** 카드는 Secondary, 상세 하단 고정 버튼은 Primary(04 S2·S3) */
  variant?: "primary" | "secondary";
  /** 상세의 공개 토글 값(JT-211). 카드는 넘기지 않는다(비공개) */
  joinOptions?: JoinOptions;
}) {
  const t = useTranslations("slotCard.action");
  const signIn = useSignInPrompt();
  const joinFlow = useJoinFlow();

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
        return action.hosting
          ? t("hostingReason", { group })
          : t("joinedReason", { group });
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
        joinFlow.openSwap(slot.id, action.conflict, group, joinOptions);
        return;
      case "join":
        // 처리 중에는 버튼이 pending이고 미터는 바뀌지 않는다(결과 후 다시 조회)
        await joinFlow.join(slot.id, joinOptions);
        return;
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
    </div>
  );
}
