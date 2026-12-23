import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { handleVeriffWebhook } from "@/lib/identity/flow";

/**
 * Veriff 결정 웹훅(JT-504). 서명은 원본 본문으로 확인해야 하므로 text()로 읽는다.
 * 본문에는 원본 신원 정보가 있다: 로그에 남기지 않고, 세션 id와 상태만 저장한다.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hmac-signature") ?? request.headers.get("vrf-hmac-signature");
  const status = await handleVeriffWebhook(rawBody, signature);
  return NextResponse.json({ ok: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
}
