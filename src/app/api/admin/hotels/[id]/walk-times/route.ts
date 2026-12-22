import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { operatorSession } from "@/lib/admin/guard";
import { walkTimesTemplate, WalkTimeLoadError } from "@/lib/admin/walk-times";
import { log } from "@/lib/log";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * 도보 시간 양식 내려받기(JT-808): GET → CSV 파일. 지금 값과 같은 지역의 장소(값 비움)가 들어 있다.
 * /api는 proxy의 운영자 검사 밖이므로 여기서 운영자와 2단계 인증을 다시 확인한다.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/admin/hotels/[id]/walk-times">) {
  const session = await operatorSession();
  if (session.access !== "ok") return new NextResponse(null, { status: session.access === "signed_out" ? 401 : 403, headers: NO_STORE });

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse(null, { status: 404, headers: NO_STORE });
  try {
    const csv = await walkTimesTemplate(id);
    if (csv === null) return new NextResponse(null, { status: 404, headers: NO_STORE });
    // 엑셀이 한글을 깨뜨리지 않도록 UTF-8 BOM을 붙인다(올릴 때는 무시)
    return new NextResponse(`\uFEFF${csv}`, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="jointable-walk-times-${id.slice(0, 8)}.csv"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    log.error("admin", "walk time template failed", {
      step: error instanceof WalkTimeLoadError ? error.step : "thrown",
      code: error instanceof WalkTimeLoadError ? error.code : undefined,
    });
    return new NextResponse(null, { status: 500, headers: NO_STORE });
  }
}
