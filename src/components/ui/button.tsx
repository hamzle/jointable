"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";
import { ICON_PROPS } from "./icon";

/**
 * shadcn/ui Button을 05 6.5절에 맞춰 고친 것.
 * - 변형: primary(화면당 1개), secondary(카드 안 참여), quiet(보조 링크), destructive(취소·차단)
 * - 높이: 기본 48px, 최소 44px(터치 영역). 그림자 없음. 포커스 링은 전역 :focus-visible(--jt-focus)
 * - 처리 중: onClick이 Promise를 돌려주거나 pending=true이면 스피너를 보이고 다시 눌러도 핸들러를 부르지 않는다.
 *   disabled 대신 aria-disabled를 써서 처리 중에도 포커스가 버튼에 남는다.
 *   참여·개설·체크인은 낙관적 UI를 쓰지 않으므로 서버 응답이 올 때까지 이 상태를 유지한다.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-input text-label whitespace-nowrap transition-colors duration-(--jt-dur-fast) ease-jt disabled:pointer-events-none disabled:border-transparent disabled:bg-muted disabled:text-disabled aria-disabled:cursor-not-allowed aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-disabled [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-soju-700 active:bg-soju-700",
        secondary:
          "border-[1.5px] border-primary bg-surface text-soju-700 hover:bg-secondary active:bg-secondary",
        quiet: "bg-transparent text-indigo-600 underline-offset-4 hover:underline",
        destructive:
          "border-[1.5px] border-destructive bg-surface text-destructive hover:bg-danger-100 active:bg-danger-100",
      },
      size: {
        default: "h-12 px-5",
        sm: "h-11 px-4",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

type ButtonProps = Omit<React.ComponentProps<"button">, "onClick"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** 바깥에서 처리 중 상태를 정할 때 (예: 폼 제출 중) */
    pending?: boolean;
    /** Promise를 돌려주면 끝날 때까지 처리 중 상태가 된다 */
    onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
  };

function Button({
  className,
  variant = "primary",
  size = "default",
  asChild = false,
  pending = false,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const [running, setRunning] = React.useState(false);
  // state는 다음 렌더까지 반영되지 않으므로, 같은 틱의 연속 탭은 ref로 막는다
  const lock = React.useRef(false);
  const busy = pending || running;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (busy || lock.current || props["aria-disabled"] === true) {
      event.preventDefault();
      return;
    }
    const result = onClick?.(event);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      lock.current = true;
      setRunning(true);
      (result as Promise<unknown>)
        .catch(() => {
          // 오류 표시는 호출한 쪽이 한다(RPC 래퍼는 throw하지 않는다)
        })
        .finally(() => {
          lock.current = false;
          setRunning(false);
        });
    }
  };

  if (asChild) {
    return (
      <Slot.Root
        data-slot="button"
        data-variant={variant}
        data-size={size}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      aria-busy={busy || undefined}
      aria-disabled={busy || props["aria-disabled"] || undefined}
      onClick={handleClick}
    >
      {busy ? <LoaderCircle {...ICON_PROPS} className="motion-safe:animate-spin" data-testid="button-spinner" /> : null}
      {children}
    </button>
  );
}

export { Button, buttonVariants };
