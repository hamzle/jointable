// 앱 로그(JT-906, D-15: 외부 도구 없이 구조화 로그). 서버에서는 한 줄 JSON으로 stdout/stderr에 쓰고
// Vercel 로그에서 본다. 외부 수집기(Sentry, 로그 드레인)를 붙일 때는 write()만 바꾼다.
// 개인정보(이메일, 이름, SNS 계정, 국적 등)를 남기지 않는다(CLAUDE.md 9절):
//   1) 필드는 허용 목록(ALLOWED_FIELDS)에 있는 이름만 남긴다. 나머지는 이름만 남고 값은 지운다
//   2) 남는 문자열 값도 이메일, 토큰, 긴 숫자(코드·전화), URL 쿼리를 가린다
// 서버·브라우저 모두에서 쓸 수 있다(RPC 래퍼가 양쪽에서 돈다). 브라우저 로그는 수집하지 않는다(JT-906 결정).

export type LogLevel = "error" | "warn" | "info";
export type LogValue = string | number | boolean | null | undefined;
export type LogFields = Record<string, LogValue>;

/** 값을 남겨도 되는 필드: 분류 값과 식별자(UUID)만. 사람을 알아볼 수 있는 값은 넣지 않는다 */
export const ALLOWED_FIELDS = new Set([
  "step", // 어느 조회·단계에서
  "code", // SQLSTATE, PostgREST·Auth 오류 코드, RPC 업무 코드
  "status", // HTTP 상태
  "rpc", // RPC 이름
  "reason", // 고정 문구로 된 사유
  "kind", // 오류 종류(thrown 등)
  "name", // Error.name(TypeError 등). 사람 이름이 아니다
  "message", // 오류 메시지(아래에서 가린다)
  "digest", // Next 오류 digest(사용자 화면의 오류 번호와 맞춘다)
  "method",
  "path", // 쿼리 문자열은 지운다
  "route", // 라우트 패턴(/[locale]/slots/[id])
  "routeType",
  "routerKind",
  "renderSource",
  "slotId",
  "requestId",
  "attempt",
  "count",
  "ms",
  "action", // 운영자 행동 코드(session.mfa_verified 등, JT-801)
]);

const MAX_STRING = 300;

/** 문자열 안의 개인정보·비밀값을 가린다 */
export function maskText(value: string): string {
  return (
    value
      // 이메일
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      // Bearer·JWT·긴 무작위 토큰
      .replace(/Bearer\s+\S+/gi, "Bearer [token]")
      .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]")
      // URL의 쿼리(인증 code, 호텔 코드, 메일 링크 서명 등)
      .replace(/\?[^\s"']*/g, "?[query]")
      // 6자리 이상 숫자(로그인·체크인 코드, 전화번호). UUID 안의 숫자(앞뒤가 - 또는 영숫자)는 그대로 둔다
      .replace(/(?<![\w-])\d{6,}(?![\w-])/g, "[digits]")
      // PostgreSQL 상세의 "(column)=(value)" 값
      .replace(/\)=\([^)]*\)/g, ")=([value])")
      .slice(0, MAX_STRING)
  );
}

function clean(fields: LogFields): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (!ALLOWED_FIELDS.has(key)) {
      out[key] = "[redacted]";
      continue;
    }
    if (key === "path" && typeof value === "string") out[key] = maskText(value.split("?")[0]);
    else out[key] = typeof value === "string" ? maskText(value) : value;
  }
  return out;
}

/** 한 줄 기록. scope는 영역("feed", "rpc"), event는 고정 문구("load failed") */
export function format(level: LogLevel, scope: string, event: string, fields: LogFields = {}): string {
  return JSON.stringify({ level, scope, event, ...clean(fields), ts: new Date().toISOString() });
}

function write(level: LogLevel, line: string) {
  // 이 파일만 console을 직접 쓴다(eslint no-console 예외)
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

/** 던져진 값을 로그 필드로(이름과 가린 메시지만) */
export function errorFields(error: unknown): LogFields {
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { kind: typeof error };
}

export const log = {
  error: (scope: string, event: string, fields?: LogFields) => write("error", format("error", scope, event, fields)),
  warn: (scope: string, event: string, fields?: LogFields) => write("warn", format("warn", scope, event, fields)),
  info: (scope: string, event: string, fields?: LogFields) => write("info", format("info", scope, event, fields)),
};
