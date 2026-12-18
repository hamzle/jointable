import { createHmac } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  PARTNER_VENUE_ID,
  participantRows,
  signInContext,
} from "./support/supabase";

// JT-403: QR 체크인(venue_qr). 카메라와 QR 인식은 브라우저에서 가짜로 바꾸고(BarcodeDetector가 정해 둔 문자열을 돌려줌),
// 서명·장소·방식·체크인은 실제 서버와 로컬 DB로 확인한다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
const users: User[] = [];
const slots: string[] = [];
let guest: User;
let codeGuest: User;
let qrSlot: string;
let codeSlot: string;
let otherVenue: string;
const MIN = 60_000;

/** 테스트에서 서명을 따로 계산한다(src/lib/qr는 server-only). 형식이 바뀌면 이 테스트가 깨져야 한다 */
async function venuePayload(venueId: string): Promise<string> {
  const { data } = await adminClient().from("venue_secrets").select("qr_secret").eq("venue_id", venueId).single().throwOnError();
  const signature = createHmac("sha256", data.qr_secret).update(`jointable:venue-qr:v1:${venueId}`).digest("base64url");
  return `v1.${venueId}.${signature}`;
}

async function verifiedVisits(userId: string): Promise<number> {
  const { data } = await adminClient().from("users").select("verified_visits").eq("id", userId).single().throwOnError();
  return data.verified_visits;
}

/** 가짜 카메라: 캔버스 스트림. 가짜 QR 인식기: 큐의 문자열을 하나씩 돌려준다 */
async function fakeCamera(page: Page, payloads: string[]) {
  await page.addInitScript((queue: string[]) => {
    const pending = [...queue];
    class FakeBarcodeDetector {
      static async getSupportedFormats() {
        return ["qr_code"];
      }
      async detect() {
        const next = pending.shift();
        return next ? [{ rawValue: next }] : [];
      }
    }
    Object.assign(window, { BarcodeDetector: FakeBarcodeDetector });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 320;
      canvas.getContext("2d")?.fillRect(0, 0, 320, 320);
      return canvas.captureStream(5);
    };
  }, payloads);
}

test.beforeAll(async () => {
  for (let i = 0; i < 4; i++) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  const [hostA, hostB] = users;
  guest = users[2]!;
  codeGuest = users[3]!;
  const { data } = await adminClient()
    .from("venue_secrets")
    .select("venue_id")
    .neq("venue_id", PARTNER_VENUE_ID)
    .limit(1)
    .single()
    .throwOnError();
  otherVenue = data.venue_id;

  // 확정, 10분 뒤 시작(체크인 창 안)
  const start = new Date(Date.now() + 10 * MIN);
  qrSlot = await createSlotFixture({
    hostId: hostA!.id,
    guestIds: [guest.id],
    max: 6,
    start,
    status: "confirmed",
    title: "E2E QR check-in",
  });
  codeSlot = await createSlotFixture({
    hostId: hostB!.id,
    guestIds: [codeGuest.id],
    max: 6,
    start,
    status: "confirmed",
    venueId: otherVenue,
    checkinMethod: "host_code",
    title: "E2E code check-in",
  });
  slots.push(qrSlot, codeSlot);
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("camera denied shows how to allow it", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await page.goto(`/slots/${qrSlot}/check-in`);
  await waitForHydration(page);
  await expect(page.getByText("Allow camera access to scan the table's QR code")).toBeVisible();
  await expect(page.getByText("allow the camera, then try again")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});

test("another venue's QR is refused, then the table's QR checks in", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  const before = await verifiedVisits(guest.id);
  await fakeCamera(page, [await venuePayload(otherVenue), await venuePayload(PARTNER_VENUE_ID)]);
  await page.goto(`/slots/${qrSlot}/check-in`);
  await waitForHydration(page);

  await expect(page.getByText("This QR code is for a different place.")).toBeVisible();
  expect(await participantRows(qrSlot, guest.id)).toEqual([{ status: "joined" }]);

  await page.getByRole("button", { name: "Scan again" }).click();
  await expect(page.getByText("You're checked in")).toBeVisible();
  expect(await participantRows(qrSlot, guest.id)).toEqual([{ status: "checked_in" }]);
  expect(await verifiedVisits(guest.id)).toBe(before + 1);

  // 다시 열면 바로 완료 화면
  await page.goto(`/slots/${qrSlot}/check-in`);
  await expect(page.getByText("You're checked in")).toBeVisible();
});

test("scanning again after check-in answers success (ALREADY_CHECKED_IN), then rate limits", async ({
  page,
  context,
  baseURL,
}) => {
  await signInContext(context, baseURL!, guest);
  const url = `/api/slots/${qrSlot}/check-in/qr`;
  const post = (payload: string) => page.request.post(url, { data: { payload } });

  const again = await post(await venuePayload(PARTNER_VENUE_ID));
  expect(await again.json()).toEqual({ ok: true, already: true, checkedInCount: null });
  // 같은 사용자·모임의 시도는 1분 5회까지(앞 테스트 2회 + 위 1회)
  expect((await (await post("v1.bad")).json()).code).toBe("INVALID_QR");
  expect((await (await post("v1.bad")).json()).code).toBe("INVALID_QR");
  const limited = await post(await venuePayload(PARTNER_VENUE_ID));
  expect(limited.status()).toBe(429);
  expect((await limited.json()).code).toBe("RATE_LIMITED");
  expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
});

test("a host_code table refuses QR check-in on the server", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, codeGuest);
  await page.goto(`/slots/${codeSlot}/check-in`);
  // host_code 모임은 스캐너 대신 코드 입력(JT-405)
  await expect(page.getByLabel("Enter the 6-digit code from your host")).toBeVisible();

  const response = await page.request.post(`/api/slots/${codeSlot}/check-in/qr`, {
    data: { payload: await venuePayload(otherVenue) },
  });
  expect(await response.json()).toEqual({ ok: false, code: "USE_HOST_CODE" });
  expect(await participantRows(codeSlot, codeGuest.id)).toEqual([{ status: "joined" }]);
});

test("the endpoint needs a session and a same-origin request", async ({ page, context, baseURL }) => {
  const url = `/api/slots/${qrSlot}/check-in/qr`;
  const payload = await venuePayload(PARTNER_VENUE_ID);
  const anonymous = await page.request.post(url, { data: { payload } });
  expect(anonymous.status()).toBe(401);
  expect(await anonymous.json()).toEqual({ ok: false, code: "AUTH_REQUIRED" });

  await signInContext(context, baseURL!, codeGuest);
  const crossSite = await page.request.post(url, { data: { payload }, headers: { origin: "https://evil.example" } });
  expect(crossSite.status()).toBe(403);
});
