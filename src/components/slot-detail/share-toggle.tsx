"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { useToast } from "@/components/ui/toast";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { setSocialSharingAction } from "@/lib/slot/actions";
import { cardAction } from "@/lib/slot/card-action";
import { useDetailLive } from "./detail-live";

/**
 * "Share my social accounts with this table"(04 S3, 01 BR-16).
 * - 비로그인이면 그리지 않는다
 * - 참여 전: 화면 값만 바꾸고 "Join this table"이 join_slot(p_share_social)로 넘긴다. 참여할 수 있을 때만 보인다
 * - 참여 후: set_social_sharing. 낙관적 UI 없이 응답 후 값을 바꾸고 다시 조회한다(열람 가능한 계정이 바뀐다)
 * - SNS 미연결이면 비활성 + "Add an account in Me", 서버를 부르지 않는다(G6)
 * - 시작 후에는 켤 수 없고 끄기만 된다(NOT_JOINED_OR_STARTED와 같은 규칙)
 * - 호스트에게는 토글 대신 안내만 보인다. 호스트 계정은 항상 로그인 사용자에게 공개된다(D-21, JT-311)
 */
const JOINABLE: readonly string[] = ["join", "swap"];

export function ShareToggle() {
  const { slot, viewer, social, shareBeforeJoin, setShareBeforeJoin } = useDetailLive();
  const t = useTranslations("slotDetail.share");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();
  const signIn = useSignInPrompt();
  const id = React.useId();
  const [pending, setPending] = React.useState(false);

  const mine = viewer.kind === "signedIn" ? viewer.bookings.find((b) => b.slotId === slot.id) : undefined;
  const serverValue = mine?.shareSocial === true;
  // 응답으로 확인한 값. 다시 조회한 값이 오면 그 값을 따른다
  const [confirmed, setConfirmed] = React.useState<{ from: boolean; value: boolean } | null>(null);
  const savedValue = confirmed && confirmed.from === serverValue ? confirmed.value : serverValue;

  if (viewer.kind !== "signedIn") return null;
  if (mine?.role === "host") {
    return (
      <p className="border-t border-border pt-4 text-body-sm text-muted-foreground" data-testid="share-host-note">
        {t("host")}
      </p>
    );
  }
  if (!mine && !JOINABLE.includes(cardAction(slot, viewer).kind)) return null;

  const checked = mine ? savedValue : shareBeforeJoin;
  const blockedOn = !social.hasLink ? "noLink" : social.started ? "started" : null;
  // 켜는 쪽만 막는다. 이미 켜져 있으면 끌 수 있다
  const disabled = !checked && blockedOn !== null;
  const hintId = `${id}-hint`;

  const onChange = async (next: boolean) => {
    if (pending || (next && blockedOn)) return;
    if (!mine) {
      setShareBeforeJoin(next);
      return;
    }
    setPending(true);
    try {
      const result = await setSocialSharingAction(slot.id, next);
      switch (result.kind) {
        case "saved":
          setConfirmed({ from: serverValue, value: result.share });
          toast.show({ message: result.share ? t("on", { group: slot.group }) : t("off", { group: slot.group }) });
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
          router.refresh();
          return;
        }
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="flex flex-col gap-1 border-t border-border pt-4" data-testid="share-toggle">
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-body text-ink has-disabled:cursor-not-allowed has-disabled:text-muted-foreground">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-busy={pending || undefined}
          aria-describedby={hintId}
          onChange={(event) => void onChange(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-(--jt-soju-700)"
        />
        {t("label", { group: slot.group })}
      </label>
      <div id={hintId} className="flex flex-col gap-0.5 pl-8 text-body-sm text-muted-foreground">
        {blockedOn === "noLink" && !checked ? (
          <p>{t("noAccount")}</p>
        ) : blockedOn === "started" && !checked ? (
          <p>{t("started", { group: slot.group })}</p>
        ) : (
          <p>{t("hint")}</p>
        )}
      </div>
      {blockedOn === "noLink" && !checked ? (
        <Link
          href="/me"
          className="ml-8 inline-flex min-h-11 w-fit items-center text-label text-indigo-600 underline-offset-4 hover:underline"
        >
          {t("addAccount")}
        </Link>
      ) : null}
    </section>
  );
}
