import en from "../../../messages/en.json";
import type { Locale } from "./routing";

export type Messages = typeof en;
type Tree = { [key: string]: string | Tree };

/** 번역이 빠진 키는 en 문구로 채운다(ja·zh는 후속 번역 전까지 부분 파일). */
export function mergeWithFallback(base: Tree, override: Tree): Tree {
  const out: Tree = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = base[key];
    out[key] =
      typeof value === "object" && typeof baseValue === "object"
        ? mergeWithFallback(baseValue, value)
        : value;
  }
  return out;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  if (locale === "en") return en;
  const override = (await import(`../../../messages/${locale}.json`)).default as Tree;
  return mergeWithFallback(en as Tree, override) as Messages;
}
