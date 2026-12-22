import { createHmac, randomBytes, scryptSync } from "node:crypto";
import type { Page } from "@playwright/test";

import { adminClient } from "./supabase";

/** 테스트에서 서명을 따로 계산한다(src/lib/qr는 server-only). 형식이 바뀌면 이 테스트가 깨져야 한다 */
export async function venuePayload(venueId: string): Promise<string> {
  const { data } = await adminClient().from("venue_secrets").select("qr_secret").eq("venue_id", venueId).single().throwOnError();
  const signature = createHmac("sha256", data.qr_secret).update(`jointable:venue-qr:v1:${venueId}`).digest("base64url");
  return `v1.${venueId}.${signature}`;
}

/** 가짜 카메라: 캔버스 스트림. 가짜 QR 인식기: 큐의 문자열을 하나씩 돌려준다 */
export async function fakeCamera(page: Page, payloads: string[]) {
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

/**
 * 장소의 직원 PIN을 정한다(JT-407 E2E). 해시 형식은 src/lib/admin/staff-pin.ts(server-only)와 같아야 한다.
 * 돌려준 함수로 원래 값으로 되돌린다(시드 장소를 같이 쓰므로).
 */
export async function setStaffPin(venueId: string, pin: string): Promise<() => Promise<void>> {
  const admin = adminClient();
  const { data: before } = await admin.from("venue_secrets").select("staff_pin_hash").eq("venue_id", venueId).single().throwOnError();
  const salt = randomBytes(16);
  const key = scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
  const hash = `scrypt$16384$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
  await admin.from("venue_secrets").update({ staff_pin_hash: hash }).eq("venue_id", venueId).throwOnError();
  return async () => {
    await admin.from("venue_secrets").update({ staff_pin_hash: before.staff_pin_hash }).eq("venue_id", venueId).throwOnError();
  };
}
