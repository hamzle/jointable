// QR 체크인 Route Handler(POST /api/slots/{id}/check-in/qr)의 요청·응답 계약. 브라우저와 서버가 함께 쓴다.
import { z } from "zod";
import { RPC_ERROR_CODES } from "@/lib/rpc/codes";

/** 앱 계층 코드: RPC 코드가 아니라 서버가 서명·장소·방식을 확인하다 정한다 */
export const QR_APP_CODES = ["INVALID_QR", "VENUE_MISMATCH", "USE_HOST_CODE"] as const;
export type QrAppCode = (typeof QR_APP_CODES)[number];

export const QR_PAYLOAD_MAX = 512;
export const qrCheckInRequest = z.strictObject({ payload: z.string().min(1).max(QR_PAYLOAD_MAX) });

export const qrCheckInResponse = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), already: z.boolean(), checkedInCount: z.number().int().nonnegative().nullable() }),
  z.object({
    ok: z.literal(false),
    code: z.enum([...QR_APP_CODES, ...RPC_ERROR_CODES, "DEFAULT"]),
    retryAfterSeconds: z.number().int().positive().optional(),
  }),
]);
export type QrCheckInResponse = z.infer<typeof qrCheckInResponse>;
export type QrFailureCode = Extract<QrCheckInResponse, { ok: false }>["code"];
