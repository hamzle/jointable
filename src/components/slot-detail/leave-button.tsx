"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { leaveSlotAction } from "@/lib/slot/actions";

/**
 * 나가기(04 S3 취소 버튼, JT-210). "Leave this table"(Destructive) → 확인 시트 → leave_slot.
 * - 마감(cancel_deadline) 이후면 늦은 취소 경고를 덧붙인다. 시트를 여는 순간의 시각으로 판단한다.
 * - 호스트면 다른 게스트가 있을 때 "Another guest will become host.", 혼자면 모임이 취소된다고 알린다.
 * - 결과로만 화면을 바꾼다: 나가면 토스트 + 다시 조회, 모임이 취소되면(slot_cancelled) 안내 후 피드로 이동.
 */
export function LeaveButton({
  slotId,
  group,
  cancelDeadline,
  hosting,
  joined,
  cancelledHref = "/",
}: {
  slotId: string;
  group: string;
  cancelDeadline: string;
  hosting: boolean;
  /** 현재 인원(joined + checked_in). 호스트 혼자면 1 */
  joined: number;
  /** 모임이 취소된 뒤 갈 곳. 상세는 피드("/"), 내 일정은 그 화면을 다시 조회("/my") */
  cancelledHref?: "/" | "/my";
}) {
  const t = useTranslations("leave");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();
  const signIn = useSignInPrompt();
  const [open, setOpen] = React.useState(false);
  const [late, setLate] = React.useState(false);

  const openSheet = () => {
    setLate(Date.now() > Date.parse(cancelDeadline));
    setOpen(true);
  };

  const leave = async () => {
    const result = await leaveSlotAction(slotId);
    if (result.kind === "slotCancelled") {
      toast.show({ message: t("cancelled", { group }) });
      // 시트는 닫히면서 쌓은 기록을 되돌린다(history.back). 그 뒤로가기가 끝난 다음 피드로 가야
      // 이동이 뒤로가기에 덮이지 않는다(Realtime으로 버튼이 먼저 사라져도 같다).
      const settled = afterHistoryBack();
      setOpen(false);
      await settled;
      if (cancelledHref === "/") router.replace("/");
      else router.refresh();
      return;
    }
    setOpen(false);
    switch (result.kind) {
      case "left":
        toast.show({ message: t("left", { group }) });
        router.refresh();
        return;
      case "signedOut":
        signIn.open();
        return;
      case "failed": {
        const { message } = result;
        toast.show({
          tone: "error",
          message: message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"),
        });
        // 이미 체크인했거나 상태가 바뀌었을 수 있다: 서버 값으로 맞춘다
        router.refresh();
        return;
      }
    }
  };

  const notes = [
    t("seat"),
    ...(hosting ? [joined > 1 ? t("hostHandover") : t("hostAlone", { group })] : []),
  ];

  return (
    <>
      <Button variant="destructive" className="w-full" onClick={openSheet}>
        {t("button", { group })}
      </Button>
      {/* 시트는 항상 마운트하고 open만 바꾼다(열린 채로 처음 마운트하면 개발 모드에서 바로 닫힌다) */}
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={t("title", { group })}
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="destructive" className="w-full" onClick={leave}>
              {t("confirm", { group })}
            </Button>
            <Button variant="secondary" offlineSafe className="w-full" onClick={() => setOpen(false)}>
              {t("stay")}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 text-body text-ink" data-testid="leave-sheet">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {late ? (
            <p className="rounded-card bg-danger-100 p-3 text-body-sm text-danger-600" data-testid="late-warning">
              {t("late")}
            </p>
          ) : null}
        </div>
      </BottomSheet>
    </>
  );
}

/** 다음 popstate(시트가 쌓은 기록을 되돌린 뒤로가기)까지 기다린다. 오지 않으면 잠시 뒤 그냥 진행한다. */
function afterHistoryBack(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener("popstate", done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 1000);
    window.addEventListener("popstate", done);
  });
}
