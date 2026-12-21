import type { QrMatrix } from "@/lib/qr/print";
import { cn } from "@/lib/utils";

/**
 * 테이블 QR 그림(JT-807). 서버가 만든 모듈 행렬만 받는다(서명 키는 화면에 오지 않는다).
 * 스캔이 잘 되도록 흰 바탕 칸과 진한 글자색 토큰으로 그린다.
 */
export function VenueQr({ matrix, label, className }: { matrix: QrMatrix; label: string; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${matrix.size} ${matrix.size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={cn("block bg-surface text-ink", className)}
      data-testid="venue-qr"
    >
      <path d={matrix.path} fill="currentColor" />
    </svg>
  );
}
