import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";

type Tree = { [key: string]: string | Tree };

function keys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`),
  );
}

describe("messages", () => {
  it("en and ko have the same keys", () => {
    expect(keys(ko as Tree).sort()).toEqual(keys(en as Tree).sort());
  });

  it("has no empty strings", () => {
    const values = (t: Tree): string[] =>
      Object.values(t).flatMap((v) => (typeof v === "string" ? [v] : values(v)));
    for (const tree of [en, ko] as Tree[]) {
      expect(values(tree).every((v) => v.trim().length > 0)).toBe(true);
    }
  });
});
