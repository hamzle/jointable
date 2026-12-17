// RPC 실패를 사용자 문구(errors.rpc.<CODE>)로 바꾼다. DB 메시지는 절대 문구에 넣지 않는다.
// 사용: const m = rpcErrorMessage(outcome, locale);
//       if (m.kind === "message") t(`rpc.${m.key}`, m.values)  // useTranslations("errors")
//       else 대화상자·화면 이동(m.code)
import type { Messages } from "@/lib/i18n/messages";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { isActionCode, isOperatorCode, type ActionCode } from "./codes";
import type { RpcFailure } from "./result";
import { errorDetails } from "./schemas";

export type RpcMessageKey = keyof Messages["errors"]["rpc"];
export type RpcMessageValues = Record<string, string | number>;

export type RpcErrorMessage =
  | { kind: "message"; key: RpcMessageKey; values: RpcMessageValues }
  | { kind: "action"; code: ActionCode; details: Record<string, unknown> };

const DEFAULT_MESSAGE: RpcErrorMessage = { kind: "message", key: "DEFAULT", values: {} };

function formatWindow(start: string, end: string, locale: Locale): string {
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  });
  return format.formatRange(new Date(start), new Date(end));
}

// 부가 필드가 문구 변수를 채우지 못하면 null → 기본 문구 (변수 자리가 그대로 보이지 않게)
function valuesFor(failure: Extract<RpcFailure, { kind: "business" }>, locale: Locale): RpcMessageValues | null {
  const { code, details } = failure;
  switch (code) {
    case "START_TOO_SOON":
    case "REQUEST_TOO_SOON": {
      const parsed = errorDetails[code].safeParse(details);
      return parsed.success ? { hours: parsed.data.min_lead_hours } : null;
    }
    case "START_TOO_FAR": {
      const parsed = errorDetails.START_TOO_FAR.safeParse(details);
      return parsed.success ? { days: Math.max(1, Math.floor(parsed.data.max_lead_hours / 24)) } : null;
    }
    case "END_TOO_LATE": {
      const parsed = errorDetails.END_TOO_LATE.safeParse(details);
      return parsed.success ? { time: parsed.data.latest_end_local } : null;
    }
    case "APPROVAL_OUT_OF_RANGE": {
      const parsed = errorDetails.APPROVAL_OUT_OF_RANGE.safeParse(details);
      if (!parsed.success) return null;
      const { party_max, approved_start, approved_end } = parsed.data;
      // 승인 요청이면 시간대가 있고, 점포 상시 허용이면 최대 인원만 있다.
      return approved_start && approved_end
        ? { scope: "window", window: formatWindow(approved_start, approved_end, locale), n: party_max }
        : { scope: "party", window: "", n: party_max };
    }
    default:
      return {};
  }
}

export function rpcErrorMessage(failure: RpcFailure, locale: Locale): RpcErrorMessage {
  if (failure.kind !== "business") return DEFAULT_MESSAGE;
  const { code } = failure;
  if (isActionCode(code)) return { kind: "action", code, details: failure.details };
  if (isOperatorCode(code)) return DEFAULT_MESSAGE; // 문구는 JT-801
  const values = valuesFor(failure, locale);
  return values ? { kind: "message", key: code, values } : DEFAULT_MESSAGE;
}
