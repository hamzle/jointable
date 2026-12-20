import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// JT-905 홈 화면 설치: scripts/generate-pwa-assets.mjs가 만든 결과물이 토큰·문구와 맞는지 확인한다.
// 색이나 이름을 바꿨는데 이 테스트가 실패하면 스크립트를 다시 돌린다(node scripts/generate-pwa-assets.mjs).
const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p));
const css = read("src/app/globals.css").toString();
const token = (name: string) => css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))![1].toLowerCase();
const en = JSON.parse(read("messages/en.json").toString());
const manifest = JSON.parse(read("public/manifest.webmanifest").toString());

/** PNG IHDR의 너비·높이 */
function pngSize(path: string) {
  const buf = read(path);
  expect(buf.subarray(1, 4).toString()).toBe("PNG");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("web app manifest", () => {
  it("is installable as a standalone app from the root", () => {
    expect(manifest).toMatchObject({ display: "standalone", start_url: "/", scope: "/", id: "/" });
  });

  it("uses the app name and description from messages", () => {
    expect(manifest.name).toBe(en.meta.appName);
    expect(manifest.short_name).toBe(en.meta.appName);
    expect(manifest.description).toBe(en.meta.description);
  });

  it("uses design token colors", () => {
    expect(manifest.background_color).toBe(token("--jt-bg"));
    expect(manifest.theme_color).toBe(token("--jt-bg"));
  });

  it("has 192 and 512 icons and a maskable icon, with matching files", () => {
    const icons = manifest.icons as { src: string; sizes: string; purpose: string }[];
    expect(icons.map((i) => `${i.sizes} ${i.purpose}`).sort()).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    for (const icon of icons) {
      const [w, h] = icon.sizes.split("x").map(Number);
      expect(pngSize(`public${icon.src}`), icon.src).toEqual({ width: w, height: h });
    }
  });
});

describe("icons", () => {
  it.each([
    ["public/icons/apple-touch-icon.png", 180],
    ["public/icons/favicon-32.png", 32],
    ["public/icons/favicon-48.png", 48],
  ])("%s is %ipx", (path, size) => {
    expect(pngSize(path)).toEqual({ width: size, height: size });
  });

  it("favicon.ico holds the generated PNGs", () => {
    const ico = read("src/app/favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1); // icon
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico.includes(read("public/icons/favicon-32.png"))).toBe(true);
  });

  it("the layout links only files that exist", () => {
    const layout = read("src/app/[locale]/layout.tsx").toString();
    const paths = [...layout.matchAll(/"(\/(?:icons\/[a-z0-9-]+\.png|manifest\.webmanifest))"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThanOrEqual(4);
    for (const p of paths) expect(existsSync(join(root, "public", p)), p).toBe(true);
  });
});
