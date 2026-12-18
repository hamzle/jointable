import { NextResponse, type NextRequest } from "next/server";
import { runQrCheckIn } from "@/lib/check-in/qr-flow";
import { qrCheckInRequest, type QrCheckInResponse } from "@/lib/check-in/qr-response";

/**
 * QR 체크인(venue_qr, JT-403). 스캔 화면이 QR 문자열을 보낸다: POST { payload }.
 * 검증 순서와 응답 코드는 src/lib/check-in/qr-flow.ts, docs/02-rpc-contract.md 3.1 참조.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/slots/[id]/check-in/qr">) {
  // 다른 사이트에서 보낸 요청은 받지 않는다(세션 쿠키가 실려 오는 경우 대비).
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== request.nextUrl.origin) return respond(403, { ok: false, code: "DEFAULT" });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return respond(415, { ok: false, code: "DEFAULT" });
  }

  const body = qrCheckInRequest.safeParse(await request.json().catch(() => null));
  // 읽을 수 없는 QR(형식 오류)은 서명 불일치와 같은 문구로 보인다.
  if (!body.success) return respond(400, { ok: false, code: "INVALID_QR" });

  const { id } = await ctx.params;
  const outcome = await runQrCheckIn({ slotId: id, payload: body.data.payload });
  const response = respond(outcome.status, outcome.body);
  if (!outcome.body.ok && outcome.body.retryAfterSeconds) {
    response.headers.set("Retry-After", String(outcome.body.retryAfterSeconds));
  }
  return response;
}

function respond(status: number, body: QrCheckInResponse) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
