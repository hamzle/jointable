import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminVenue, VenueLoadError } from "@/lib/admin/venues";
import { log } from "@/lib/log";
import { qrSvgDocument, venueQrMatrix } from "@/lib/qr/print";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * 테이블 QR 이미지 내려받기(JT-807): GET → SVG 파일. /api는 proxy의 운영자 검사 밖이므로 여기서 운영자와
 * 2단계 인증을 다시 확인한다. 서명 키는 내보내지 않고 서명된 페이로드를 담은 QR 그림만 돌려준다.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/admin/venues/[id]/qr">) {
  const session = await operatorSession();
  if (session.access !== "ok") return new NextResponse(null, { status: session.access === "signed_out" ? 401 : 403, headers: NO_STORE });

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse(null, { status: 404, headers: NO_STORE });
  try {
    const venue = await loadAdminVenue(id);
    const matrix = venue ? await venueQrMatrix(venue.id) : null;
    if (!venue || !matrix) return new NextResponse(null, { status: 404, headers: NO_STORE });
    const body = qrSvgDocument(matrix, `JoinTable QR ${venue.nameEn ?? venue.nameKo}`);
    return new NextResponse(body, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="jointable-qr-${venue.id.slice(0, 8)}.svg"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch (error) {
    log.error("admin", "venue qr download failed", {
      step: error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof VenueLoadError ? error.code : undefined,
    });
    return new NextResponse(null, { status: 500, headers: NO_STORE });
  }
}
