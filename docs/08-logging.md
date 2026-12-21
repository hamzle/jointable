# 08. 로그와 오류 모니터링 (JT-906)

D-15 결정: **외부 도구 없이 구조화 로그.** 서버가 남기는 로그를 Vercel 로그에서 본다. 수집 범위는 서버만(브라우저 오류는 화면의 오류 상태로만 보인다).

## 1. 어디서 남기나

| 경로 | 무엇 | 파일 |
|---|---|---|
| 잡히지 않은 서버 오류 | 서버 컴포넌트, Route Handler, Server Action, proxy | `src/instrumentation.ts` (`onRequestError`) |
| 잡은 오류 | 조회 실패(단계·코드), RPC 시스템 오류, 메일 발송 실패 등 | 각 모듈이 `log.error(scope, event, fields)` |
| RPC 업무 오류(`ok=false`) | 남기지 않는다(정상 흐름). 문서에 없는 코드만 `warn` | `src/lib/rpc/result.ts` |

사용자에게는 오류 화면과 기본 문구만 보인다. DB 메시지와 상세는 서버 로그에만 있다(RPC는 `kind: "system"` → `errors.rpc.default`).

## 2. 형식

한 줄 JSON. `error`는 stderr, 나머지는 stdout.

```json
{"level":"error","scope":"feed","event":"load failed","step":"slots","code":"57014","ts":"2026-12-20T09:12:03.120Z"}
{"level":"error","scope":"request","event":"unhandled error","name":"TypeError","message":"…","digest":"2817463021","method":"GET","path":"/slots/…","route":"/[locale]/slots/[id]","routeType":"render","routerKind":"App Router","ts":"…"}
```

- `scope`: 영역(`feed`, `rpc`, `check-in`, `email`, `request` …). `event`: 고정 문구.
- `digest`: Next가 사용자 오류 화면에 주는 번호와 같다. 문의가 오면 이 값으로 찾는다.

## 3. 개인정보 규칙 (CLAUDE.md 9절)

`src/lib/log`만 `console`을 쓴다(ESLint `no-console`, `tests/log.test.ts`가 확인).

1. **허용 목록:** 값이 남는 필드는 `ALLOWED_FIELDS`(step, code, status, rpc, reason, kind, name, message, digest, method, path, route, routeType, routerKind, renderSource, slotId, requestId, attempt, count, ms, action)뿐이다. `action`은 운영자 행동 코드(`session.mfa_verified` 등, JT-801)다. 다른 이름의 필드는 `"[redacted]"`가 된다.
2. **값 가림:** 남는 문자열도 이메일 → `[email]`, Bearer·JWT → `[token]`·`[jwt]`, URL 쿼리 → `?[query]`, 6자리 이상 숫자(로그인·체크인 코드, 전화) → `[digits]`, PostgreSQL 상세 `(칸)=(값)` → `([value])`로 바꾸고 300자로 자른다. `path`는 쿼리를 지운다.
3. **넣지 않는 것:** 이메일, 이름(`display_name`, first name), SNS 계정, 국적, 연령대, 성별, 자유 입력 문구(신고 상세, 요청 메모), 쿠키·헤더, 체크인 코드, QR 페이로드. 사용자 ID는 넣지 않는다(필요하면 `slotId`처럼 모임·요청 ID).
4. 가림은 안전장치다. 오류 메시지에 사용자 입력을 넣어 던지지 않는다.

## 4. 보는 법과 알림

- **보기:** Vercel 프로젝트 → Logs. `level:error`, `scope`, `digest`로 거른다.
- **운영자 감사:** 운영자 행동 자체는 로그가 아니라 DB `admin_audit_log`에 남는다(02 3.10). 서버 로그에는 `admin/action forbidden`(warn, 운영자 아닌 Action 호출)과 `admin/audit write failed`(error, 감사 기록 실패)만 남는다. 후자는 알림 대상이다.
- **알림:** 크론은 JT-901 헬스 체크(`/api/health/cron`)를 외부 업타임 모니터가 본다. 서버 오류율 알림은 Vercel 요금제가 제공하는 알림 기능이나 로그 드레인을 배포 때 정한다(9.4 파일럿 체크리스트 "오류 모니터링 확인").
- **나중에 도구를 붙일 때:** `src/lib/log/index.ts`의 `write()`에서 보내면 된다(가림은 그 앞에서 끝난다). 외부 사업자로 보내면 개인정보 처리방침(제3자 제공·국외 이전) 문구를 함께 확인한다.
