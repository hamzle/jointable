import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { operatorSession } from "@/lib/admin/guard";
import { HotelLoadError, loadAdminHotel, lobbyQr } from "@/lib/admin/hotels";
import { log } from "@/lib/log";
import { qrSvgDocument } from "@/lib/qr/print";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * 로비 QR 이미지 내려받기(JT-809): GET → SVG 파일. /api는 proxy의 운영자 검사 밖이므로 여기서 운영자와
 * 2단계 인증을 다시 확인한다. 서버에 APP_URL이 없으면 인쇄할 주소를 만들 수 없어 503.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/admin/hotels/[id]/qr">) {
  const session = await operatorSession();
  if (session.access !== "ok") return new NextResponse(null, { status: session.access === "signed_out" ? 401 : 403, headers: NO_STORE });

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse(null, { status: 404, headers: NO_STORE });
  try {
    const hotel = await loadAdminHotel(id);
    if (!hotel) return new NextResponse(null, { status: 404, headers: NO_STORE });
    const qr = lobbyQr(hotel.qrCode);
    if (!qr) return new NextResponse(null, { status: 503, headers: NO_STORE });
    const body = qrSvgDocument(qr.matrix, `JoinTable lobby QR ${hotel.name}`);
    return new NextResponse(body, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="jointable-lobby-qr-${hotel.id.slice(0, 8)}.svg"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch (error) {
    log.error("admin", "hotel qr download failed", {
      step: error instanceof HotelLoadError ? error.step : "thrown",
      code: error instanceof HotelLoadError ? error.code : undefined,
    });
    return new NextResponse(null, { status: 500, headers: NO_STORE });
  }
}
