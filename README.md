# JoinTable

외국인 여행자와 현지인이 소그룹 모임을 열고 합류하는 모바일 웹(PWA). 작업 규칙은 `CLAUDE.md`, 설계는 `docs/`를 본다.

## 준비물

- Node.js 22, pnpm 10
- Docker (로컬 Supabase용)

## 처음 실행

```bash
pnpm install
pnpm supabase start          # 로컬 Supabase (Docker)
pnpm supabase db reset       # supabase/migrations + seed 재적용
pnpm gen:types               # src/types/database.ts 생성
cp .env.example .env.local   # 값은 `pnpm supabase status`에서 확인
pnpm dev
```

## 스크립트

| 명령 | 내용 |
|---|---|
| `pnpm dev` | 개발 서버 |
| `pnpm build` | 프로덕션 빌드 |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | 라우트 타입 생성 후 `tsc --noEmit` |
| `pnpm test` | Vitest |
| `pnpm test:db` | DB 테스트(pgTAP, `supabase/tests/database`). 로컬 Supabase가 떠 있어야 한다 |
| `pnpm check:bundle` | `pnpm build` 뒤 실행. 브라우저용 산출물(`.next/static`)에 서버 전용 키가 없는지 검사 |
| `pnpm gen:types` | 로컬 DB에서 `src/types/database.ts` 생성 (직접 수정 금지) |

## 데이터베이스

- `supabase/migrations/20261217000000_v2_1_baseline.sql`: 개발문서 v2.1 부록 A의 SQL 원문
- `supabase/migrations/20261217000100_v2_2_non_partner_venues.sql`: `docs/01`·`docs/02`를 기준으로 **재구성한** v2.2 변경. 원본 v2.2 SQL을 받으면 대조한다
- `supabase/seed.sql`: 가상 숙소 3곳, 제휴 장소 6곳(지역당 3곳, 혜택 포함), 운영자 등록 장소 2곳(요청 승인 필요 1, 상시 허용 1), 도보 시간. 테스트 사용자는 넣지 않는다
- 적용된 마이그레이션은 고치지 않고 새 파일을 추가한다

## Supabase 클라이언트

| 파일 | 쓰는 곳 | 키 |
|---|---|---|
| `src/lib/supabase/client.ts` | 클라이언트 컴포넌트 | anon 키 + 사용자 세션(RLS 적용) |
| `src/lib/supabase/server.ts` | 서버 컴포넌트, Server Action, Route Handler | anon 키 + 사용자 세션(RLS 적용) |
| `src/lib/supabase/admin.ts` | 서버 전용 RPC, 비밀 테이블 | service role(RLS 우회). 권한 검증 뒤에만 |
| `src/lib/supabase/proxy-session.ts` | `src/proxy.ts` | 세션 쿠키가 있을 때만 토큰 갱신 |

`server.ts`, `admin.ts`, `proxy-session.ts`는 `import "server-only"`로 시작한다. 클라이언트 컴포넌트가 import하면 빌드가 실패한다.
