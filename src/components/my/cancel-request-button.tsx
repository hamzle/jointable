"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { cancelRequestAction } from "@/lib/venue-request/actions";

/**
 * 요청 카드의 "Cancel request"(04 S4b, JT-702). 확인 시트 → cancel_venue_request → 토스트 + 다시 조회.
 * 승인된 요청이면 "We'll let the restaurant know."를 덧붙인다. 실패하면 문구를 보이고 서버 값으로 맞춘다
 * (이미 사용·만료되어 REQUEST_NOT_CANCELLABLE일 수 있다).
 */
export function CancelRequestButton({
  requestId,
  placeName,
  approved,
}: {
  requestId: string;
  placeName: string;
  approved: boolean;
}) {
  const t = useTranslations("placeRequests");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();
  const signIn = useSignInPrompt();
  const [open, setOpen] = React.useState(false);

  const cancel = async () => {
    const result = await cancelRequestAction(requestId);
    setOpen(false);
    switch (result.kind) {
      case "cancelled":
        toast.show({ message: t("cancelled") });
        break;
      case "signedOut":
        signIn.open();
        return;
      case "failed":
        toast.show({ tone: "error", message: tErrors(`rpc.${result.message.key}`, result.message.values) });
        break;
    }
    router.refresh();
  };

  return (
    <>
      <Button variant="destructive" size="sm" aria-label={t("cancelLabel", { place: placeName })} onClick={() => setOpen(true)}>
        {t("cancel")}
      </Button>
      {/* 시트는 항상 마운트하고 open만 바꾼다 */}
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={t("cancelTitle")}
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="destructive" className="w-full" onClick={cancel}>
              {t("cancelConfirm")}
            </Button>
            <Button variant="secondary" offlineSafe className="w-full" onClick={() => setOpen(false)}>
              {t("keep")}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-2 text-body text-ink" data-testid="cancel-request-sheet">
          <p className="text-label">{placeName}</p>
          <p>{approved ? t("cancelApproved") : t("cancelBody")}</p>
        </div>
      </BottomSheet>
    </>
  );
}
