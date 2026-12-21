import "server-only";
// 테이블 QR 인쇄물(JT-807). 페이로드는 체크인과 같은 서명 문자열(v1.<venue_id>.<서명>)이고 URL이 아니다(JT-403 결정).
// 서명 키를 읽으므로 서버에서만 만든다. 화면에는 모듈 행렬만 넘긴다.
import qrcode from "qrcode-generator";
import { signVenuePayload } from "./payload";
import { loadVenueQrSecret } from "./venue-secret";

/** QR 둘레의 빈 칸(모듈 수). 표준 권장값 4 */
export const QR_QUIET_ZONE = 4;

export type QrMatrix = {
  /** 빈 칸을 포함한 한 변의 모듈 수 */
  size: number;
  /** 어두운 모듈을 그리는 SVG path(d). 좌표 단위는 모듈 1칸 */
  path: string;
};

/** 문자열을 QR 행렬로 바꾼다. 오류 정정 M(인쇄물 긁힘·얼룩 대비) */
export function qrMatrix(text: string): QrMatrix {
  const code = qrcode(0, "M");
  code.addData(text, "Byte");
  code.make();
  const count = code.getModuleCount();
  const parts: string[] = [];
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) parts.push(`M${col + QR_QUIET_ZONE} ${row + QR_QUIET_ZONE}h1v1h-1z`);
    }
  }
  return { size: count + QR_QUIET_ZONE * 2, path: parts.join("") };
}

/** 장소의 체크인 QR 행렬. 장소 키가 없으면 null */
export async function venueQrMatrix(venueId: string): Promise<QrMatrix | null> {
  const secret = await loadVenueQrSecret(venueId);
  if (!secret) return null;
  return qrMatrix(signVenuePayload(venueId, secret));
}

/**
 * 내려받기용 독립 SVG 파일. 인쇄소·문서 편집기에서 그대로 쓰도록 흰 바탕에 검은 모듈로 고정한다
 * (스캐너가 읽는 대비. 화면 색 토큰과는 상관없는 인쇄 자산이다).
 */
export function qrSvgDocument(matrix: QrMatrix, title: string): string {
  const escaped = title.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${matrix.size} ${matrix.size}" width="1024" height="1024" shape-rendering="crispEdges" role="img">`,
    `<title>${escaped}</title>`,
    `<rect width="100%" height="100%" fill="white"/>`,
    `<path d="${matrix.path}" fill="black"/>`,
    `</svg>`,
  ].join("\n");
}
