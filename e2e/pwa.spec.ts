import { expect, test } from "@playwright/test";

// JT-905 홈 화면 설치: manifest와 아이콘이 로케일 rewrite(proxy) 없이 그대로 제공되고 페이지가 연결한다.
test("the page links the manifest and icons, and they are served", async ({ page, request }) => {
  await page.goto("/");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBe("/manifest.webmanifest");
  const appleHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(appleHref).toBe("/icons/apple-touch-icon.png");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Join a table with locals/);

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  const body = (await manifest.json()) as { icons: { src: string }[] };
  for (const src of [...body.icons.map((i) => i.src), appleHref!, "/favicon.ico"]) {
    const res = await request.get(src);
    expect(res.status(), src).toBe(200);
    expect(res.headers()["content-type"], src).toMatch(/image\//);
  }
});

test("Korean pages carry the Korean description", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "NEXT_LOCALE", value: "ko", url: baseURL! }]);
  await page.goto("/");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /현지인/);
});
