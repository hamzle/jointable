"use client";

import * as React from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "./icon";

/**
 * 토스트 (05 6.7절): 하단 탭바 위 16px, 4초 뒤 사라짐, 성공·오류 아이콘, aria-live="polite".
 * 알림 영역은 항상 DOM에 있어야 스크린리더가 새 내용을 읽는다(내용만 바뀐다).
 * 문구는 호출하는 쪽이 번역해서 넘긴다: toast.show({ message: t("toast.joined") })
 */
export const TOAST_DURATION_MS = 4000;
const MAX_VISIBLE = 3;

type ToastTone = "success" | "error";
type ToastInput = { message: string; tone?: ToastTone };
type ToastItem = Required<ToastInput> & { id: number };

const ToastContext = React.createContext<{ show: (toast: ToastInput) => void } | null>(null);

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common");
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const nextId = React.useRef(0);
  const timers = React.useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = React.useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const show = React.useCallback(
    ({ message, tone = "success" }: ToastInput) => {
      const id = nextId.current++;
      setToasts((list) => [...list, { id, message, tone }].slice(-MAX_VISIBLE));
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), TOAST_DURATION_MS),
      );
    },
    [dismiss],
  );

  React.useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const value = React.useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        data-slot="toast-region"
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--jt-tabbar-height)+1rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-full max-w-md flex-col gap-2 px-4"
      >
        {toasts.map((toast) => {
          const Icon = toast.tone === "error" ? CircleAlert : CircleCheck;
          return (
            <div
              key={toast.id}
              data-tone={toast.tone}
              className="pointer-events-auto flex items-center gap-3 rounded-input bg-ink py-1 pr-1 pl-4 text-body-sm text-surface shadow-toast"
            >
              <Icon
                {...ICON_PROPS}
                className={toast.tone === "error" ? "size-5 shrink-0 text-danger-100" : "size-5 shrink-0 text-soju-100"}
              />
              <p className="min-w-0 flex-1 py-2">{toast.message}</p>
              <button
                type="button"
                aria-label={t("dismiss")}
                onClick={() => dismiss(toast.id)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-chip"
              >
                <X {...ICON_PROPS} className="size-5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
