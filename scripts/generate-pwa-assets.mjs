// JT-905: 홈 화면 설치용 아이콘(임시 워드마크)과 manifest를 만든다. 결과는 public/에 커밋한다.
// 색은 src/app/globals.css 토큰에서, 이름·설명은 messages/en.json에서 읽는다(값을 이 파일에 두지 않는다).
// 다시 만들 때: node scripts/generate-pwa-assets.mjs
//   (Playwright Chromium 사용. 미리 설치된 브라우저가 따로 있으면 PW_CHROMIUM_EXECUTABLE로 경로를 준다)
// tests/pwa.test.ts가 결과물과 토큰·문구가 맞는지 확인한다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
const token = (name) => {
  const m = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token ${name} not found`);
  return m[1].toLowerCase();
};
const color = { brand: token("--jt-soju-600"), onBrand: token("--jt-surface"), bg: token("--jt-bg") };
const messages = JSON.parse(readFileSync(join(root, "messages/en.json"), "utf8"));
// setContent 페이지(about:blank)는 file:// 글꼴을 읽지 못하므로 data URL로 넣는다
const font = `data:font/woff2;base64,${readFileSync(join(root, "node_modules/pretendard/dist/web/static/woff2/Pretendard-ExtraBold.woff2")).toString("base64")}`;

// 임시 워드마크: 브랜드 바탕에 흰 글자. 큰 아이콘은 "Join / Table" 두 줄, 작은 아이콘은 "J".
// maskable은 안전 영역(지름 80%) 안에 글자를 두려고 글자를 더 작게 한다.
const ICONS = [
  { file: "icons/icon-192.png", size: 192, kind: "wordmark", scale: 1 },
  { file: "icons/icon-512.png", size: 512, kind: "wordmark", scale: 1 },
  { file: "icons/icon-maskable-512.png", size: 512, kind: "wordmark", scale: 0.72 },
  { file: "icons/apple-touch-icon.png", size: 180, kind: "wordmark", scale: 0.9 },
  { file: "icons/favicon-32.png", size: 32, kind: "letter", scale: 1 },
  { file: "icons/favicon-48.png", size: 48, kind: "letter", scale: 1 },
];

function html({ size, kind, scale }) {
  // 작은 아이콘(.ico 안)은 모서리를 둥글게 해 투명 픽셀을 둔다: Chromium은 불투명한 그림을 RGB로 저장하는데 .ico 안 PNG는 RGBA여야 한다
  const inner =
    kind === "letter"
      ? `<div style="font-size:${size * 0.72 * scale}px;line-height:1">J</div>`
      : `<div style="font-size:${size * 0.22 * scale}px;line-height:1.02;text-align:center;letter-spacing:-0.02em">Join<br>Table</div>`;
  return `<!doctype html><html><head><style>
@font-face{font-family:W;src:url("${font}") format("woff2");font-weight:800}
html,body{margin:0;width:${size}px;height:${size}px}
#i{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${color.brand};color:${color.onBrand};font-family:W;font-weight:800${
    kind === "letter" ? `;border-radius:${Math.round(size * 0.2)}px` : ""
  }}
</style></head><body><div id="i">${inner}</div></body></html>`;
}

/** PNG들을 그대로 담은 .ico(Windows Vista 이후 PNG 항목 지원) */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

const browser = await chromium.launch(
  process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {},
);
const favicons = [];
for (const icon of ICONS) {
  const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 });
  await page.setContent(html(icon));
  await page.evaluate(() => document.fonts.ready);
  if (!(await page.evaluate(() => document.fonts.check('800 16px W')))) throw new Error("wordmark font did not load");
  // omitBackground: 알파 채널이 있는 RGBA PNG(.ico 안의 PNG는 RGBA여야 한다). 바탕은 #i가 채운다(body 배경은 캔버스 전체로 번진다)
  const data = await page.screenshot({ type: "png", omitBackground: true });
  const out = join(root, "public", icon.file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, data);
  if (icon.kind === "letter") favicons.push({ size: icon.size, data });
  await page.close();
}
await browser.close();
writeFileSync(join(root, "src/app/favicon.ico"), ico(favicons));

const manifest = {
  name: messages.meta.appName,
  short_name: messages.meta.appName,
  description: messages.meta.description,
  id: "/",
  start_url: "/",
  scope: "/",
  display: "standalone",
  orientation: "portrait",
  background_color: color.bg,
  theme_color: color.bg,
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};
writeFileSync(join(root, "public/manifest.webmanifest"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log("wrote public/icons/*, public/manifest.webmanifest, src/app/favicon.ico");
