import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge에 JoinTable 토큰 이름을 알려준다.
 * 알려주지 않으면 `text-title`(글자 크기)과 `text-ink`(색)를 같은 그룹으로 보고 하나를 지운다.
 * globals.css의 --text-*, --radius-*, --shadow-* 와 같은 목록을 유지한다(tests/tokens.test.ts가 검사).
 */
export const TEXT_TOKENS = ["time", "code", "title-lg", "title", "body", "body-sm", "label", "caption"] as const;
export const RADIUS_TOKENS = ["plate", "chip", "input", "card", "sheet"] as const;
export const SHADOW_TOKENS = ["sheet", "toast"] as const;

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [...TEXT_TOKENS],
      radius: [...RADIUS_TOKENS],
      shadow: [...SHADOW_TOKENS],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
