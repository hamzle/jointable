"use client";

import * as React from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog } from "radix-ui";

import { cn } from "@/lib/utils";
import { ICON_PROPS } from "./icon";

/**
 * 바텀시트 (05 6.6절). Radix Dialog가 포커스 트랩, ESC 닫기, 닫힌 뒤 여는 요소로 포커스 복귀를 맡는다.
 * - 위쪽 radius r-sheet, 그랩바, 최대 높이 92dvh, 배경 막 ink 40%, 하단 safe-area
 * - 브라우저 뒤로가기로 닫힌다: 열릴 때 기록을 하나 쌓고, 뒤로가기(popstate)가 오면 닫는다.
 *   다른 방법(ESC, 닫기 버튼)으로 닫히면 쌓은 기록을 되돌린다.
 * - footer를 주면 스크롤 영역과 하단 고정 행동 영역이 나뉜다.
 */
type BottomSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
};

/**
 * 시트가 스스로 닫히며 부른 history.back()은 비동기로 끝난다. 그 사이에 다른 시트가 열리면(예: 첫 참여 안내 → 약관 동의)
 * 새 기록을 쌓은 뒤에 뒤로가기가 끝나 새 시트가 닫히고, 새 시트가 닫힐 때 한 번 더 뒤로 가 페이지를 벗어난다.
 * 그래서 닫히며 부른 뒤로가기가 끝날 때까지(popstate) 새 시트는 기록을 쌓지 않고 기다린다.
 */
let pendingBack: Promise<void> | null = null;

function backFromClose() {
  pendingBack = new Promise((resolve) => {
    window.addEventListener(
      "popstate",
      () => {
        pendingBack = null;
        resolve();
      },
      { once: true },
    );
  });
  window.history.back();
}

function useCloseOnBack(open: boolean, close: () => void) {
  const closeRef = React.useRef(close);
  React.useEffect(() => {
    closeRef.current = close;
  });

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    let pushedHref: string | null = null;
    let closedByBack = false;

    const onPopState = () => {
      closedByBack = true;
      closeRef.current();
    };
    const start = () => {
      if (!active) return;
      window.history.pushState(window.history.state, "");
      pushedHref = window.location.href;
      window.addEventListener("popstate", onPopState);
    };
    if (pendingBack) void pendingBack.then(start);
    else start();

    return () => {
      active = false;
      if (pushedHref === null) return;
      window.removeEventListener("popstate", onPopState);
      // 시트 안의 링크로 다른 페이지에 갔다면(주소가 바뀌었다면) 기록을 건드리지 않는다
      if (!closedByBack && window.location.href === pushedHref) backFromClose();
    };
  }, [open]);
}

function BottomSheet({ open, onOpenChange, title, description, children, footer, className }: BottomSheetProps) {
  const t = useTranslations("common");
  useCloseOnBack(open, () => onOpenChange(false));

  // Radix는 Dialog.Trigger로 열었을 때만 포커스를 되돌린다. 어떤 버튼으로 열든 되돌아가도록
  // 열리는 순간 포커스가 있던 요소를 기억한다(layout effect는 Radix의 포커스 이동보다 먼저 실행된다).
  const returnFocusTo = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) returnFocusTo.current = document.activeElement;
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          onEscapeKeyDown={(event) => {
            // 시트 안의 열린 목록(combobox)은 Esc로 목록만 닫는다
            const target = event.target;
            if (target instanceof Element && target.closest('[role="combobox"][aria-expanded="true"]')) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            const target = returnFocusTo.current;
            if (target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-sheet bg-surface text-ink shadow-sheet",
            "data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in",
            className,
          )}
        >
          <div aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-chip bg-border" />
          <div className="flex shrink-0 items-start gap-2 pt-2 pr-2 pl-4">
            <div className="min-w-0 flex-1 py-2">
              <Dialog.Title className="text-title">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-1 text-body-sm text-muted-foreground">{description}</Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close
              aria-label={t("close")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-chip text-muted-foreground hover:bg-muted"
            >
              <X {...ICON_PROPS} className="size-5" />
            </Dialog.Close>
          </div>
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto px-4 pt-2",
              footer ? "pb-4" : "pb-[calc(1.5rem+env(safe-area-inset-bottom))]",
            )}
          >
            {children}
          </div>
          {footer ? (
            <div className="shrink-0 border-t border-border px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { BottomSheet };
export type { BottomSheetProps };
