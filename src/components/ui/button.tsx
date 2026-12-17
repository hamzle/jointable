import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

/**
 * shadcn/ui Button을 05 6.5절에 맞춰 고친 것.
 * - 변형: primary(화면당 1개), secondary(카드 안 참여), quiet(보조 링크), destructive(취소·차단)
 * - 높이: 기본 48px, 최소 44px(터치 영역). 그림자 없음. 포커스 링은 전역 :focus-visible(--jt-focus)
 * 처리 중 스피너·중복 탭 차단은 JT-008에서 추가한다.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-input text-label whitespace-nowrap transition-colors duration-(--jt-dur-fast) ease-jt disabled:pointer-events-none disabled:border-transparent disabled:bg-muted disabled:text-disabled [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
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

function Button({
  className,
  variant = "primary",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
