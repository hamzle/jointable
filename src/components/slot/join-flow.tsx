"use client";

import { ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/i18n/navigation";
import { saveIntent } from "@/lib/intent";
import { joinSlotAction, type JoinActionResult } from "@/lib/slot/actions";
import type { Booking } from "@/lib/slot/card-action";
import {
  subscribeJoinRequests,
  takeJoinRequest,
} from "@/lib/slot/join-requests";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { SwapDialog } from "./swap-dialog";

/**
 * 참여 흐름(04 S2, JT-208). 카드·상세 버튼과 로그인 후 재개가 모두 여기를 거친다.
 * 1. 첫 참여면 "Before your first table" 시트 → "Got it, join this table"을 눌러야 join_slot을 부른다.
 *    확인하면 이 기기에 표시해 두어(참여가 실패해도) 다시 띄우지 않는다. 기록이 생기면 다른 기기에서도 안 뜬다.
 * 2. 결과로만 화면을 바꾼다(낙관적 UI 없음): 성공 토스트 + 다시 조회, TIME_CONFLICT는 교체 대화상자,
 *    PROFILE_INCOMPLETE는 문구 + 온보딩 시트(이미 온보딩한 사용자면 정지라서 일반 안내만, JT-803), 그 밖은 04 4절 문구(NOT_AVAILABLE은 사유를 드러내지 않는다).
 * 3. 교체(JT-209): 대화상자의 "Swap and join"이 같은 모임으로 join_slot(p_swap=true)을 다시 부른다.
 *    응답이 올 때까지 대화상자는 열린 채 버튼만 처리 중이고, 성공하면 "Swapped to this table" + 다시 조회(두 모임의 미터),
 *    실패하면 4절 문구만 보인다(기존 일정은 서버가 그대로 둔다).
 * 4. 상세의 공개 토글(JT-211) 값은 안내 시트·교체 대화상자를 거쳐도 join_slot(p_share_social)까지 이어진다.
 *    로그인 후 재개된 참여는 비공개(기본값)로 들어간다.
 */
export const FIRST_JOIN_SEEN_KEY = "jt_first_join_seen";

/** 상세의 공개 토글 값(JT-211). 안내 시트·교체 대화상자를 거쳐도 그대로 join_slot에 넘긴다 */
export type JoinOptions = { shareSocial?: boolean };

type JoinFlow = {
  /** 참여를 시작한다. 시트가 열리거나 결과가 반영되면 끝난다(버튼은 그동안 처리 중) */
  join: (slotId: string, options?: JoinOptions) => Promise<void>;
  /** 미리 감지한 시간 겹침: slotId(합류하려는 모임)의 교체 대화상자를 연다 */
  openSwap: (slotId: string, booking: Booking, group: string, options?: JoinOptions) => void;
};

const JoinFlowContext = React.createContext<JoinFlow | null>(null);

export function useJoinFlow() {
  const context = React.useContext(JoinFlowContext);
  if (!context)
    throw new Error("useJoinFlow must be used inside <JoinFlowProvider>");
  return context;
}

function safetySeen(): boolean {
  try {
    return window.localStorage.getItem(FIRST_JOIN_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSafetySeen(): void {
  try {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
  } catch {
    // 저장소를 못 쓰면 다음에도 안내가 뜬다(안전한 쪽)
  }
}

type Safety = { slotId: string; cancelDeadline: string; group: string; shareSocial: boolean };

export function JoinFlowProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("join");
  const tErrors = useTranslations("errors");
  const tCard = useTranslations("slotCard");
  const locale = useLocale();
  const toast = useToast();
  const router = useRouter();
  const signIn = useSignInPrompt();

  const [safety, setSafety] = React.useState<Safety | null>(null);
  const [safetyOpen, setSafetyOpen] = React.useState(false);
  const [swap, setSwap] = React.useState<{
    open: boolean;
    slotId: string | null;
    booking: Booking | null;
    lateCancel: boolean;
    group: string;
    shareSocial: boolean;
  }>({
    open: false,
    slotId: null,
    booking: null,
    lateCancel: false,
    group: "dining",
    shareSocial: false,
  });

  const apply = React.useCallback(
    (slotId: string, result: JoinActionResult, shareSocial: boolean) => {
      switch (result.kind) {
        case "needsSafety":
          setSafety({
            slotId,
            cancelDeadline: result.cancelDeadline,
            group: result.group,
            shareSocial,
          });
          setSafetyOpen(true);
          return;
        case "joined":
          toast.show({
            message: result.swapped
              ? t("swapped", { group: result.group })
              : t("joined", { group: result.group }),
          });
          router.refresh();
          return;
        case "conflict":
          setSwap({
            open: true,
            slotId,
            booking: result.booking,
            lateCancel: pastCancelDeadline(result.booking),
            group: result.group,
            shareSocial,
          });
          return;
        case "profileIncomplete":
          toast.show({
            tone: "error",
            message: tErrors("rpc.PROFILE_INCOMPLETE"),
          });
          // 온보딩을 마치면 보존한 의도로 다시 참여 흐름에 들어온다
          saveIntent({ kind: "join", slotId });
          signIn.openOnboarding();
          return;
        case "restricted":
          toast.show({ tone: "error", message: tErrors("accountRestricted.body") });
          return;
        case "consent":
          // 동의를 마치면 보존한 의도로 다시 참여 흐름에 들어온다
          saveIntent({ kind: "join", slotId });
          signIn.openConsent();
          return;
        case "signedOut":
          signIn.open({ kind: "join", slotId });
          return;
        case "failed": {
          const { message } = result;
          toast.show({
            tone: "error",
            message:
              message.kind === "message"
                ? tErrors(`rpc.${message.key}`, message.values)
                : tErrors("rpc.DEFAULT"),
          });
          return;
        }
      }
    },
    [router, signIn, t, tErrors, toast],
  );

  const join = React.useCallback(
    async (slotId: string, options: JoinOptions = {}) => {
      const shareSocial = options.shareSocial === true;
      apply(
        slotId,
        await joinSlotAction(slotId, { safetyConfirmed: safetySeen(), shareSocial }),
        shareSocial,
      );
    },
    [apply],
  );

  const confirmSafety = async () => {
    if (!safety) return;
    markSafetySeen();
    const result = await joinSlotAction(safety.slotId, {
      safetyConfirmed: true,
      shareSocial: safety.shareSocial,
    });
    setSafetyOpen(false);
    apply(safety.slotId, result, safety.shareSocial);
  };

  const confirmSwap = async () => {
    const { slotId, shareSocial } = swap;
    if (!slotId) return;
    // 교체할 일정이 있다는 것은 첫 참여가 아니라는 뜻이라 안내를 거치지 않는다
    const result = await joinSlotAction(slotId, {
      safetyConfirmed: true,
      swap: true,
      shareSocial,
    });
    setSwap((current) => ({ ...current, open: false }));
    apply(slotId, result, shareSocial);
  };

  // 로그인·온보딩 뒤 재개된 참여 요청
  React.useEffect(() => {
    const handle = () => {
      const slotId = takeJoinRequest();
      if (slotId) void join(slotId);
    };
    const unsubscribe = subscribeJoinRequests(handle);
    handle(); // 구독 전에 들어온 요청도 처리한다
    return unsubscribe;
  }, [join]);

  const value = React.useMemo<JoinFlow>(
    () => ({
      join,
      openSwap: (slotId, booking, group, options = {}) =>
        setSwap({
          open: true,
          slotId,
          booking,
          lateCancel: pastCancelDeadline(booking),
          group,
          shareSocial: options.shareSocial === true,
        }),
    }),
    [join],
  );

  const deadline = safety
    ? deadlineText(new Date(safety.cancelDeadline), locale, tCard)
    : "";
  const group = safety?.group ?? "dining";

  return (
    <JoinFlowContext value={value}>
      {children}
      {/* 시트는 항상 마운트하고 open만 바꾼다(열린 채로 처음 마운트하면 개발 모드에서 바로 닫힌다) */}
      <BottomSheet
        open={safetyOpen}
        onOpenChange={setSafetyOpen}
        title={t("safety.title", { group })}
        footer={
          <div className="flex flex-col gap-2">
            <Button className="w-full" onClick={confirmSafety}>
              {t("safety.confirm", { group })}
            </Button>
            <Button
              variant="quiet"
              offlineSafe
              className="w-full"
              onClick={() => setSafetyOpen(false)}
            >
              {t("safety.notNow")}
            </Button>
          </div>
        }
      >
        <ul
          className="flex flex-col gap-3 text-body text-ink"
          data-testid="first-join-safety"
        >
          {[
            t("safety.publicVenue"),
            t("safety.tellFriend"),
            t("safety.freeCancel", { deadline }),
          ].map((line) => (
            <li key={line} className="flex items-start gap-2">
              <ShieldCheck
                {...ICON_PROPS}
                className="mt-0.5 size-5 shrink-0 text-soju-700"
              />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </BottomSheet>
      <SwapDialog
        open={swap.open}
        onOpenChange={(open) => setSwap((current) => ({ ...current, open }))}
        group={swap.group}
        booking={swap.booking}
        lateCancel={swap.lateCancel}
        onSwap={confirmSwap}
      />
    </JoinFlowContext>
  );
}

/** 겹치는 일정의 취소 마감이 지났는지(교체하면 늦은 취소, D-9 G7). 모르면 false: 최종 판단은 join_slot */
function pastCancelDeadline(booking: Booking | null): boolean {
  return booking?.cancelDeadline !== undefined && Date.now() > Date.parse(booking.cancelDeadline);
}

/** "Today 16:30" / "Tomorrow 16:30" / "Sat, Dec 20 16:30" (Asia/Seoul) */
function deadlineText(
  at: Date,
  locale: string,
  tCard: ReturnType<typeof useTranslations<"slotCard">>,
): string {
  const day = dayLabel(at, new Date(), locale);
  return `${day.kind === "date" ? day.text : tCard(day.kind)} ${timeLabel(at, locale)}`;
}
