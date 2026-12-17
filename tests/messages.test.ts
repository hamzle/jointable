import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import ja from "../messages/ja.json";
import ko from "../messages/ko.json";
import zh from "../messages/zh.json";
import { loadMessages, mergeWithFallback } from "../src/lib/i18n/messages";
import { routing } from "../src/lib/i18n/routing";

type Tree = { [key: string]: string | Tree };

function keys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`),
  );
}
const values = (t: Tree): string[] =>
  Object.values(t).flatMap((v) => (typeof v === "string" ? [v] : values(v)));

describe("messages", () => {
  it("en and ko have the same keys", () => {
    expect(keys(ko as Tree).sort()).toEqual(keys(en as Tree).sort());
  });

  it.each([
    ["ja", ja],
    ["zh", zh],
  ])("%s only uses keys that exist in en (missing keys fall back to en)", (_, tree) => {
    const enKeys = new Set(keys(en as Tree));
    expect(keys(tree as Tree).filter((k) => !enKeys.has(k))).toEqual([]);
  });

  it("has no empty strings", () => {
    for (const tree of [en, ko, ja, zh] as Tree[]) {
      expect(values(tree).every((v) => v.trim().length > 0)).toBe(true);
    }
  });

  it("names every supported locale in the switcher", () => {
    expect(Object.keys(en.localeSwitcher.names).sort()).toEqual([...routing.locales].sort());
  });
});

describe("fallback", () => {
  it("fills missing keys from the base and keeps overrides", () => {
    const merged = mergeWithFallback({ a: { b: "B", c: "C" }, d: "D" }, { a: { b: "b2" } });
    expect(merged).toEqual({ a: { b: "b2", c: "C" }, d: "D" });
  });

  it("ja messages contain every en key", async () => {
    const merged = await loadMessages("ja");
    expect(keys(merged as Tree).sort()).toEqual(keys(en as Tree).sort());
    expect(merged.localeSwitcher.label).toBe(ja.localeSwitcher.label);
    expect(merged.common.offline).toBe(en.common.offline);
  });
});
