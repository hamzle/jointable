# 06. 백로그 (작업 단위 · 인수 조건)

> 기준 문서: `CLAUDE.md`, `01-domain-rules.md`, `02-rpc-contract.md`, `04-screens.md`, `05-design-tokens.md`, `JoinTable_개발문서_v2.1.docx`.
> 문서끼리 다르면 우선순위는 **SQL(`jointable_v2_2_schema.sql`) > 01·02 > 04·05 > docx**다. 이 백로그에서 발견한 불일치는 7절에 모았다.
> 작업 방식은 `CLAUDE.md` 12절을 따른다. **한 번에 항목 하나**만 구현하고, 완료 전에 DoD를 확인한다.

## 0. 읽는 법

각 항목의 구성은 다음과 같다.

| 필드 | 뜻 |
|---|---|
| ID | `JT-<에픽><번호>`. 커밋·PR 제목에 붙인다(예: `feat: JT-203 SlotCard`) |
| 상태 | **Ready**(바로 착수 가능) / **Blocked**(13절의 결정이 먼저 필요) / **Done**(구현 완료, 커밋 제목에 ID) / **Later**(MVP 이후, 12절) |
| 선행 | 먼저 끝나야 하는 항목 |
| 참조 | 구현 전에 읽을 문서의 절 |
| 범위 | 이 항목에서 만드는 것 |
| 인수 조건 | Given / When / Then. 테스트로 옮길 수 있게 쓴다 |
| 범위 밖 | 이 항목에서 하지 않는 것(다른 항목이 맡음) |

**공통 DoD (모든 항목, 개별 항목에서 반복하지 않음)**

- [ ] 인수 조건 충족
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` 통과
- [ ] 클라이언트 직접 쓰기, 하드코딩 문구, 카테고리 이름 분기(`if (category === ...)`)가 없음
- [ ] 쓰는 RPC의 오류 코드가 모두 `errors.rpc.<CODE>`로 매핑됨
- [ ] 화면 항목이면 다섯 상태(로딩, 정상, 빈 상태, 오류, 비로그인)와 en·ko 문구가 있음
- [ ] 색·radius·그림자는 토큰만 사용(`05-design-tokens.md`)
- [ ] 새 환경변수는 `.env.example`에 키만 추가
- [ ] 변경 파일과 확인 방법을 요약해 보고

## 1. 마일스톤

| 마일스톤 | 목표 | 에픽 | 완료 신호 | 상태 (2026-12-21) |
|---|---|---|---|---|
| M0 기반 | 빈 화면이 토큰·i18n·Supabase·RPC 래퍼 위에서 뜬다 | E0 | `supabase db reset` 후 `pnpm dev`로 셸 화면, 권한 회귀 테스트 통과 | 완료. JT-007 확장은 03을 구현에서 정리해 마침(2026-12-23) |
| M1 들어오기 | 호텔 QR로 들어와 로그인·온보딩까지 마친다 | E1 | 시드 호텔 QR → 온보딩 완료 E2E | 완료(`e2e/scenarios/m1-arrive.spec.ts`) |
| M2 참여하기 | 피드에서 모임을 보고 참여·교체·취소한다 | E2 | 참여·교체·취소 E2E, 실시간 좌석 반영 | 완료(`m2-join`) |
| M3 열기 | 인증된 호스트가 제휴 장소에 모임을 연다 | E3, E5 일부 | 개설 → 다른 계정 참여 → 확정 E2E | 완료(`m3-host`). 호스트 인증은 수동 인증 값 픽스처. 수동 인증 흐름은 JT-502·806에서 완료, X OAuth(JT-503)·신분증 인증(JT-504, Veriff) 완료 |
| M4 만나기 | 체크인하고 혜택을 쓴다 | E4 | QR·코드 체크인, 혜택 발급·사용 E2E | 완료(`m4-meet`, 혜택 사용 처리 JT-407 포함) |
| M5 안전 | 알림, 신고, 차단 | E6 | 알림 센터, 신고·차단 E2E | 완료(`m5-safety`) |
| M6 비제휴 장소 | 장소 요청 → 승인 → 개설 | E7, E8 일부 | 요청부터 개설까지 E2E(운영자 처리는 서버 스크립트 가능) | 완료(`m6-request`, 승인은 서버 스크립트. 운영자 화면 처리는 JT-805 `admin-venue-requests`) |
| M7 운영·출시 | 운영자 화면, 크론, 모니터링, PWA | E8, E9 | 파일럿 체크리스트(9.4) 통과 | 크론·통합 테스트·E2E·접근성·PWA·로그 완료(JT-901~906). 운영자 역할·가드(JT-801)·신고 큐(JT-802)·사용자 정지(JT-803)·모임 강제 취소(JT-804)·제휴 장소·혜택·QR 관리(JT-807)·숙소 등록·로비 QR(JT-809)·장소 요청 처리(JT-805)·SNS 수동 인증 큐(JT-806)·도보 시간 입력(JT-808) 완료. 운영자 화면은 모두 완료, **9.4 체크리스트** 남음 |

**남은 작업 (2026-12-23):** Ready 항목 없음. 나머지는 13절 결정을 기다린다. 파일럿 체크리스트 점검 결과는 `docs/10-pilot-readiness.md`. 권한 문서에서 찾은 `slot_roster` 행 범위(03 7절 P-1·P-2)는 `slots_read`와 같은 범위로 좁혀 해결했다(2026-12-23).

정책만 정하면 되는 것(구현은 현재 동작 그대로): D-11 법무 문구. D-9 나가기·교체·호스트 이탈은 결정해 JT-212로 반영했다. D-1·D-2·D-8은 현재 기본값 유지로 결정했다. 배포 순서는 `docs/11-deploy-checklist.md`.

권장 순서: M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7. 같은 마일스톤 안에서는 ID 순서를 따른다.

---

## 2. E0 기반

### JT-001 프로젝트 스캐폴딩
- **상태** Done · **선행** 없음 · **참조** CLAUDE.md 2~4절
- **범위** Next.js(App Router, 착수 시점 최신 안정 메이저), TypeScript `strict`, pnpm, Tailwind, shadcn/ui 초기화, ESLint, Vitest. `package.json` 스크립트: `dev` `build` `lint` `typecheck` `test` `test:e2e` `gen:types`. 폴더 구조는 CLAUDE.md 4절.
- **인수 조건**
  - Given 새 클론, When `pnpm install && pnpm build`를 실행하면, Then 오류 없이 빌드된다.
  - Given 코드에 `any`를 쓰면, When `pnpm lint`를 실행하면, Then 실패한다.
  - Given 샘플 단위 테스트 1개, When `pnpm test`를 실행하면, Then 통과한다.
- **확정 전 항목** pnpm, Vitest, Playwright는 CLAUDE.md에서 "기본 제안"이다. 착수 전에 확인받는다(13절 D-17).

### JT-002 디자인 토큰 연결
- **상태** Done · **선행** JT-001 · **참조** 05 2~5절
- **범위** `:root` CSS 변수(색, 서체, radius, 그림자, 모션)를 전역 CSS에 정의하고 Tailwind 테마에 연결한다. Pretendard Variable 자체 호스팅(`next/font/local`, 서브셋, `swap`), ja·zh 로케일 폰트 스택. shadcn/ui 기본 색을 토큰으로 덮어쓴다. `prefers-reduced-motion` 전역 처리.
- **인수 조건**
  - Given `src/` 아래 컴포넌트에 hex 색이나 임의 `rounded-[..]`, `shadow-[..]` 값이 있으면, When lint(또는 전용 검사 스크립트)를 실행하면, Then 실패한다. 토큰 정의 파일은 예외다.
  - Given shadcn `Button`, When 기본 variant로 렌더링하면, Then 배경이 `--jt-soju-600`이다(검정 아님).
  - Given `prefers-reduced-motion: reduce`, When 바텀시트를 열면, Then 전환 없이 즉시 표시된다.
- **범위 밖** 개별 컴포넌트(JT-008).

### JT-003 다국어(next-intl)
- **상태** Done · **선행** JT-001 · **참조** CLAUDE.md 10절, 04 2절
- **범위** 기본 `en`, 지원 `ko` `ja` `zh`. 첫 방문은 브라우저 언어를 따르고 수동 변경을 쿠키에 저장한다. `<html lang>`을 현재 로케일로 설정. `messages/*.json` 키 구조(`common.*`, `errors.rpc.*`, `screens.<S>.*`, `slot.noun.<group>`).
- **인수 조건**
  - Given `Accept-Language: ko`, When 첫 방문하면, Then UI가 한국어이고 `<html lang="ko">`다.
  - Given `en.json`에 있는 키가 `ko.json`에 없으면, When `pnpm test`를 실행하면, Then 키 동등성 테스트가 실패한다. (ja·zh는 누락 시 en으로 대체하며 테스트 대상이 아니다.)
  - Given 언어를 수동으로 바꾸면, When 새로고침하면, Then 선택이 유지된다.

### JT-004 로컬 Supabase, 마이그레이션, 시드, 타입 생성
- **상태** Done · **선행** JT-001 · **참조** 01 1절, 02 6절, docx 부록 A
- **범위** `supabase/migrations/`에 v2.2 스키마를 첫 마이그레이션으로 넣는다. `seed.sql`: 지역 2곳(홍대·연남, 종로·을지로), 카테고리 전체(Phase 1은 `dining_meal`, `dining_drink`만 `enabled`), 호텔 2곳 이상(`qr_code`), 제휴 장소(지역당 3곳 이상, 혜택 포함), `curated` 장소 1곳, `venue_walk_times`. 테스트 사용자는 seed가 아니라 테스트 헬퍼로 만든다. `pnpm gen:types` → `types/database.ts`.
- **인수 조건**
  - Given 빈 로컬 DB, When `supabase db reset`을 실행하면, Then 마이그레이션과 시드가 오류 없이 적용된다.
  - Given 적용 후, When `pnpm gen:types`를 실행하면, Then `types/database.ts`가 생성되고 `pnpm typecheck`가 통과한다.
  - Given 시드, When `activity_categories`를 조회하면, Then `enabled=true`는 `dining_meal`, `dining_drink` 두 개다.
- **범위 밖** pg_cron 등록(JT-901).

### JT-005 Supabase 클라이언트 3종과 비밀값 경계
- **상태** Done · **선행** JT-004 · **참조** CLAUDE.md 9절
- **범위** `lib/supabase/client.ts`(브라우저), `server.ts`(서버, 쿠키 세션), `admin.ts`(service role, `import 'server-only'`). 미들웨어에서 세션 갱신. `.env.example`.
- **인수 조건**
  - Given 클라이언트 컴포넌트가 `lib/supabase/admin.ts`를 import하면, When 빌드하면, Then 빌드가 실패한다.
  - Given `.env.example`, When 검사하면, Then `SUPABASE_SERVICE_ROLE_KEY`와 QR 서명 키에 `NEXT_PUBLIC_` 접두사가 없다.
  - Given 프로덕션 빌드 산출물(`.next/static`), When service role 키 값을 검색하면, Then 나오지 않는다.

### JT-006 RPC 타입 래퍼와 오류 코드 매핑
- **상태** Done · **선행** JT-003, JT-005 · **참조** 02 1·4·5절, 04 4절
- **범위** `lib/rpc/`: RPC별 래퍼 함수, `RpcResult` Zod 스키마, `RpcErrorCode` 유니온, 업무 오류와 시스템 오류 구분(`error`가 있으면 기본 문구 + 서버 로그). `messages/en.json`·`ko.json`에 `errors.rpc.<CODE>` 전체(04 4절) 추가.
- **인수 조건**
  - Given `RpcErrorCode`의 모든 값, When 테스트를 실행하면, Then 각 코드에 en·ko 문구가 있다. 대화상자·화면 이동으로 처리하는 코드(`TIME_CONFLICT`, `HOST_VERIFICATION_REQUIRED`, `VENUE_APPROVAL_REQUIRED`)는 예외 목록에 명시된다.
  - Given RPC가 알 수 없는 `code`를 반환하면, When 래퍼가 처리하면, Then 기본 오류 문구 키를 반환한다.
  - Given Supabase가 `error`(예: CHECK 위반)를 반환하면, When 래퍼가 처리하면, Then 사용자에게는 기본 문구만 가고 DB 메시지는 화면에 나오지 않는다.
  - Given 응답이 `RpcResult` 스키마와 맞지 않으면, When 파싱하면, Then 시스템 오류로 처리된다.
- **범위 밖** 운영자 전용 코드(`INVALID_DECISION` 등)의 문구는 JT-801에서 추가했다(14절 I-12).

### JT-007 권한 회귀 테스트
- **상태** Done · **선행** JT-004 · **참조** 03 전체, 01 6절 불변식
- **범위** anon·authenticated·service role 각각으로 테이블·뷰·RPC 접근을 검사하는 통합 테스트. 03은 원본이 제공되지 않아(14절 I-1) 마이그레이션의 실제 권한에서 정리해 썼다(2026-12-23).
- **구현** 동작 테스트 `permissions.test.sql`(최소 집합 + 직접 쓰기 허용 경로 3.3), 카탈로그 스냅샷 `permissions_catalog.test.sql`(모든 테이블·뷰의 RLS·GRANT, 컬럼 GRANT, 정책, 함수 EXECUTE, `slot_roster` 컬럼, Realtime 게시 대상), 문서 동기화 Vitest `tests/permissions-doc.test.ts`. 새 테이블·정책·함수는 03과 스냅샷 기대값을 고치지 않으면 테스트가 실패한다.
- **인수 조건**
  - Given 로그인 사용자, When `venue_secrets`나 `slot_checkin_codes`를 select하면, Then 0행 또는 권한 오류다(불변식 10).
  - Given 로그인 사용자, When `slots`·`participants`에 insert/update하면, Then 권한 오류다.
  - Given 로그인 사용자, When 본인 `users.gender`·`nationality`·`age_group`을 update하면, Then 권한 오류다(불변식 9).
  - Given 로그인 사용자, When `perform_check_in`, `redeem_benefit`, `mark_social_verified`, `resolve_venue_request`, `refresh_slot_status`를 호출하면, Then 권한 오류다.
  - Given 사용자 A, When 사용자 B의 `social_links`, `notifications`, `participants`를 조회하면, Then 0행이다.
  - Given 로그인 사용자, When `reports`·`blocks`에 다른 사람 이름으로 쓰거나 허용되지 않은 컬럼을 쓰면, Then 권한 오류다. `notifications`는 본인 행의 `read_at`만 바뀐다.
  - Given 03의 권한 표, When DB 카탈로그와 비교하면, Then 테이블·정책·컬럼 GRANT·함수 EXECUTE가 모두 같다.

### JT-008 공통 UI 컴포넌트
- **상태** Done · **선행** JT-002, JT-003 · **참조** 05 6절, 8절
- **범위** Button(Primary/Secondary/Quiet/Destructive, 처리 중 스피너·중복 탭 차단), BottomSheet(그랩바, 92dvh, 포커스 트랩, ESC·뒤로가기 닫힘, safe-area), Toast(`aria-live="polite"`, 4초), EmptyState, Skeleton(정적), StatusPill, FilterChips. 화면 다섯 상태를 감싸는 패턴(예: `<ScreenState>`).
- **인수 조건**
  - Given 처리 중인 Button, When 다시 탭하면, Then 핸들러가 다시 호출되지 않는다.
  - Given 열린 BottomSheet, When ESC를 누르거나 브라우저 뒤로가기를 하면, Then 닫히고 포커스가 여는 요소로 돌아간다.
  - Given StatusPill `open/confirmed/full/cancelled`, When 렌더링하면, Then 각각 05 6.3의 색·아이콘·문구를 쓰고 색 없이도 아이콘과 문구로 구분된다.
  - Given 모든 컴포넌트, When axe 검사를 하면, Then 위반이 없고 터치 영역이 44px 이상이다.

### JT-009 앱 셸과 전역 배너
- **상태** Done · **선행** JT-008 · **참조** 04 1~2절, 05 4절·6.7
- **범위** `max-w-md` 중앙 컬럼, 하단 TabBar 4개(Tables, My, Alerts, Me), 워드마크. 오프라인 배너("You're offline", 쓰기 버튼 비활성). 인앱 브라우저 배너(WeChat, LINE, Instagram, KakaoTalk 감지).
- **인수 조건**
  - Given 비로그인, When My·Alerts·Me 탭을 누르면, Then 로그인 시트가 열리고 의도(이동할 탭)가 보존된다(시트 자체는 JT-102).
  - Given KakaoTalk 인앱 브라우저 UA, When 아무 화면이나 열면, Then 상단에 "Open in your browser to sign in" 배너가 보인다.
  - Given 오프라인, When 화면을 보면, Then 배너가 보이고 Primary·Secondary 쓰기 버튼이 비활성이며 사유 문구가 있다.
  - Given 데스크톱 폭(≥768px), When 화면을 보면, Then 448px 컬럼이 가운데 있고 양옆은 `--jt-bg`다.

---

## 3. E1 진입 · 로그인 · 온보딩

### JT-101 호텔 QR 진입 (S0)
- **상태** Done · **선행** JT-009 · **참조** 04 S0
- **범위** `/?h=<hotel_code>` 서버 처리: 호텔 조회 → 지역·숙소 컨텍스트 쿠키. 로그인 사용자는 `users.current_hotel_id` 갱신. 잘못된 코드는 컨텍스트 없이 피드 + 지역 선택. 첫 방문 소개 시트(한 번만).
- **인수 조건**
  - Given 시드 호텔 코드, When `/?h=<code>`로 들어오면, Then 피드 머리에 "Near {hotel}, {area}"가 보이고 쿼리 없는 `/`로 정리된다.
  - Given 존재하지 않는 코드, When 들어오면, Then 오류 없이 피드가 열리고 지역 선택이 보인다.
  - Given 로그인 사용자, When 다른 호텔 QR로 들어오면, Then `current_hotel_id`가 그 호텔로 바뀐다(허용된 컬럼 update).
  - Given 소개 시트를 한 번 닫은 사용자, When 다시 방문하면, Then 시트가 뜨지 않는다.

### JT-102 로그인 시트와 의도 보존
- **상태** Done · **선행** JT-101 · **참조** 04 1절·S1, docx Step 1
- **범위** Google, Apple, 이메일 OTP. 의도(`join` + slot_id, `create`, 탭 이동)를 쿠키로 보존하고 로그인·온보딩 후 **서버에서 재검증한 뒤 실행**한다. 실패하면 사유 문구.
- **인수 조건**
  - Given 비로그인 사용자가 "Join this table"을 누르면, When 로그인과 온보딩을 마치면, Then `join_slot`이 서버에서 한 번 호출되고 결과(성공 토스트 또는 사유)가 보인다.
  - Given 그 사이 모임이 마감됐으면, When 돌아오면, Then `SLOT_FULL` 문구가 보이고 자동 재시도하지 않는다.
  - Given 이메일 OTP, When 잘못된 코드를 여러 번 넣으면, Then 서버 rate limit 문구(`RATE_LIMITED`)가 보인다(Supabase Auth 기본 제한 사용 가능).
  - Given Apple 로그인에서 이메일 숨김·이름 미제공, When 가입하면, Then `handle_new_user`가 실패하지 않고 온보딩으로 이어진다.
- **범위 밖** OAuth 제공자 콘솔 설정(운영 작업).

### JT-103 온보딩 1단계 (필수)
- **상태** Done · **선행** JT-102 · **참조** 04 S1, 02 2.1
- **범위** 이름 입력(필수, 로그인 계정 이름으로 미리 채움. 2026-12-28 추가, `20270109000000_onboarding_display_name.sql`), 국가 검색 드롭다운(ISO alpha-2, 국기 + 코드), 연령대, 성별 4종, 사용 언어, 필수 체크 3개, Women Only·성별 변경 안내, first name만 노출 안내. `complete_onboarding`.
- **인수 조건**
  - Given 체크 3개 중 하나라도 꺼져 있으면, When 화면을 보면, Then `Continue`가 비활성이고 사유가 보인다.
  - Given 이메일 코드로 가입한 사용자, When 이름을 비우고 제출하면, Then 입력 옆에 문구가 보이고 RPC를 호출하지 않는다.
  - Given 국가로 영국을 고르면, When 저장하면, Then `nationality='GB'`가 전송된다.
  - Given 입력 값이 CHECK 범위 밖이면, When 제출하면, Then Zod가 먼저 막고 RPC를 호출하지 않는다.
  - Given 이미 온보딩한 사용자, When `ALREADY_ONBOARDED`를 받으면, Then 오류 없이 다음 단계로 진행한다.

### JT-104 온보딩 2단계 SNS 연결 (선택)
- **상태** Done · **선행** JT-103 · **참조** 04 S1, 02 2.5
- **범위** 플랫폼 칩 8종, 계정 ID 입력(앞 `@` 제거), 동의 체크, `upsert_social_link`. "Add account" / "Skip for now". 건너뛰어도 게스트 참여 가능 안내.
- **인수 조건**
  - Given 동의 체크가 꺼져 있으면, When "Add account"를 누르면, Then 버튼이 비활성이거나 `CONSENT_REQUIRED` 문구가 입력 옆에 보인다.
  - Given `@anna.kr`, When 제출하면, Then `p_handle='anna.kr'`로 전송된다.
  - Given 형식 위반 ID, When 제출하면, Then `INVALID_HANDLE` 문구가 입력 옆에 `aria-describedby`로 연결된다.
  - Given "Skip for now", When 누르면, Then 보존된 의도가 실행된다(JT-102).

---

## 4. E2 피드 · 상세 · 참여

### JT-201 TableMeter
- **상태** Done · **선행** JT-008 · **참조** 05 6.1, 5절
- **범위** 입력 `joined`, `min`, `max`, `participants[]`. 찬 자리(soju 채움 + 이니셜, 호스트는 indigo 링), 성사 필요 빈자리(ember 점선), 선택 빈자리(border 점선). 카드 28px·상세 36px. 두 줄 문구. 새 접시 0.85→1 전환.
- **인수 조건**
  - Given `joined=3, min=4, max=6`, When 렌더링하면, Then 찬 3 + ember 1 + 회색 2 원이고 문구는 "3 of 6 seats taken" / "1 more person confirms this table"(ko: "6자리 중 3자리가 찼어요" / "1명이 더 오면 확정돼요")다.
  - Given `joined=4, min=4, max=6`, When 렌더링하면, Then ember 링이 없고 문구는 확정 문구("확정됨, 2자리 남았어요")다.
  - Given 컨테이너, When 스크린리더로 읽으면, Then `role="img"`와 상태를 설명하는 `aria-label`이 있다.
  - Given `max=12` 초과 입력, When 렌더링하면, Then 줄바꿈되고 레이아웃이 깨지지 않는다.
  - Given reduced motion, When `joined`가 늘면, Then 전환 없이 바뀐다.

### JT-202 ProfileChip, TrustBadge, VenueBadge, WomenOnlyTag
- **상태** Done · **선행** JT-008 · **참조** 05 6.4·6.7, 04 S2 장소 배지
- **범위** ProfileChip(국기 + 국가 코드, first name, 연령대, 성별 아이콘, 방문 인증 횟수). TrustBadge(계정 인증·본인 인증, 탭하면 설명 시트). VenueBadge(`partner` / `curated` / 공공 장소 없음). WomenOnlyTag.
- **인수 조건**
  - Given 국기 이모지가 렌더링되지 않는 환경, When ProfileChip을 보면, Then 국가 코드(`US`)가 함께 보인다.
  - Given TrustBadge 탭, When 시트가 열리면, Then "계정이 본인 소유임을 확인했어요. 안전을 보장하는 것은 아니에요."가 보인다.
  - Given `venue_source='curated'`, When VenueBadge를 렌더링하면, Then "Checked with the venue"(indigo, `BadgeCheck`)이고 "안전" 같은 표현이 없다.

### JT-203 SlotCard
- **상태** Done · **선행** JT-201, JT-202 · **참조** 05 6.2, 04 S2
- **범위** 순서: 시작 시각(`time` 토큰) + 날짜 라벨 / StatusPill → 제목(2줄) → 장소 + 도보 시간 또는 집결지 → TableMeter → 호스트 ProfileChip → 태그 칩 → 행동 버튼(Secondary). 카드 전체가 상세 링크이고 버튼은 별도 포커스 대상. 장소를 읽을 수 없을 때 대체 표시(G19).
- **인수 조건**
  - Given 숙소 컨텍스트가 있고 `venue_walk_times`에 값이 있으면, When 카드를 보면, Then "7 min walk from your hotel"이 보인다. 컨텍스트가 없으면 지역명만 보인다.
  - Given 키보드 사용자, When Tab으로 이동하면, Then 카드 링크와 버튼에 각각 포커스가 가고 포커스 링이 `--jt-focus`다.
  - Given 장소 행을 읽을 수 없는 슬롯(`flagged` 장소), When 카드를 보면, Then 오류 없이 장소 대체 문구가 보인다.
  - Given 날짜, When 오늘·내일·그 밖이면, Then "Today" / "Tomorrow" / "Sat, Dec 20"이다(Asia/Seoul 기준).
- **범위 밖** 버튼 상태 규칙(JT-206).

### JT-204 피드 조회, 필터, 정렬
- **상태** Done · **선행** JT-203 · **참조** 04 S2, 02 7절
- **범위** 서버 컴포넌트 조회(`status in open/confirmed/full`, `start_time > now()`, `enabled` 카테고리). 날짜 칩, 카테고리 칩, Women only 토글, "Partner places only" 필터, 지역 스위치(`?area=`). 그룹 탭은 `enabled` 그룹이 2개 이상일 때만. 정렬: 시작 빠른 순 → 채움 비율 높은 순 → full은 뒤로. 빈 상태·오류 상태. "Host a table" 버튼.
- **인수 조건**
  - Given Phase 1 시드, When 피드를 열면, Then 그룹 탭이 보이지 않는다.
  - Given 테스트에서 `tour_palace`를 `enabled`로 바꾸면, When 피드를 열면, Then Dine / Explore 탭이 나타난다(코드 변경 없음).
  - Given 같은 18:30 모임 A(3/6, min 4)와 B(1/6), When 정렬하면, Then A가 먼저다. full 모임은 같은 시각의 다른 모임 뒤에 온다.
  - Given 결과 0건, When 피드를 보면, Then "No tables here yet." / "Be the first to host one for tonight." / "Host a table"이 보인다.
  - Given 비로그인, When 피드를 보면, Then 카드와 참가자 요약이 보인다(노출 범위는 13절 D-2: 기본안 유지로 결정).

### JT-205 피드 실시간 갱신
- **상태** Done · **선행** JT-204 · **참조** 04 S2 실시간, CLAUDE.md 10절
- **범위** `slots`의 `joined_count`, `status` Realtime 구독(`participants`는 구독하지 않음). TableMeter 갱신, `aria-live` 알림. 스크롤 중에는 재정렬하지 않고 "New updates" 칩.
- **인수 조건**
  - Given 두 브라우저, When B가 참여하면, Then A의 카드 미터와 문구가 새로고침 없이 바뀐다.
  - Given A가 스크롤 중, When 정렬 순서가 바뀔 변화가 오면, Then 카드 순서는 그대로이고 "New updates" 칩이 보인다. 칩을 누르면 재정렬된다.
  - Given 구독 연결이 끊겼다 다시 붙으면, When 재연결하면, Then 피드를 다시 조회해 상태를 맞춘다.

### JT-206 카드 행동 버튼 규칙
- **상태** Done · **선행** JT-204 · **참조** 04 S2 표
- **범위** 상태 행렬: 참여 가능 / 시간 겹침 사전 감지 → "Swap and join" / 마감 / Women only 비대상 / 이미 참여 / 비로그인. 로그인 사용자의 내 활성 일정(본인 `participants`)으로 겹침을 미리 감지한다. 비활성 버튼에는 사유 한 줄.
- **인수 조건**
  - Given 6개 조건 각각, When 카드를 렌더링하면, Then 04 S2 표의 문구·활성 여부·동작과 일치한다(단위 테스트로 6가지 모두).
  - Given 사전 감지는 없지만 서버가 `TIME_CONFLICT`를 반환하면, When 결과를 받으면, Then 교체 대화상자가 열린다(UI 판단은 보조).
  - Given 비활성 버튼, When 화면을 보면, Then 사유 문구가 있다.

### JT-207 모임 상세 (S3)
- **상태** Done · **선행** JT-203 · **참조** 04 S3, 02 7절
- **범위** 시간 범위, 상태·태그, 큰 미터, 장소(공식 링크, 지도 링크, 도보 시간), 언어, 비용 안내, 무료 취소 마감(`cancel_deadline`), 비제휴 장소 안내, 참가자 목록(`slot_roster`만), `⋯` 메뉴(Report). 하단 고정 Primary 버튼. 상세도 Realtime 구독.
- **인수 조건**
  - Given 상세 화면 코드, When 정적 검사(grep)하면, Then `from('users')`로 타인을 조회하지 않고 `slot_roster`만 쓴다.
  - Given `venue_source='curated'`, When 상세를 보면, Then "Not a partner place, but we checked with them. You pay the venue directly."와 혜택이 없다는 설명이 보인다.
  - Given 존재하지 않는 ID, When 열면, Then 빈 상태 문구와 피드로 가는 버튼이 보인다.
  - Given 취소된 모임, When 열면, Then 상태가 "취소됨"이고 참여 버튼이 없다.

### JT-208 참여 흐름과 첫 참여 안전 안내
- **상태** Done · **선행** JT-206, JT-207 · **참조** 04 S2 첫 참여 안내, 02 2.3
- **범위** Server Action으로 `join_slot` 호출. 첫 참여 직전 한 번만 "Before your first table" 시트(마감 시각 변수 포함). 성공 토스트 "Joined this table". 낙관적 UI 금지.
- **인수 조건**
  - Given 첫 참여, When 버튼을 누르면, Then 안전 안내 시트가 뜨고 "Got it, join this table"을 눌러야 RPC가 호출된다. 두 번째 참여부터는 뜨지 않는다.
  - Given RPC 응답 전, When 화면을 보면, Then 미터가 미리 바뀌지 않고 버튼이 처리 중 상태다.
  - Given `WOMEN_ONLY`, `SLOT_FULL`, `ADULT_REQUIRED`, `NOT_AVAILABLE`, `SLOT_CLOSED`, `PROFILE_INCOMPLETE`, When 각각 받으면, Then 04 4절 문구가 보인다. `PROFILE_INCOMPLETE`는 온보딩 시트를 연다.
  - Given 차단 관계로 `NOT_AVAILABLE`, When 문구를 보면, Then 차단 사실이 드러나지 않는다.

### JT-209 교체(스왑) 대화상자
- **상태** Done · **선행** JT-208 · **참조** 04 S3 교체 대화상자, 01 BR-04
- **범위** `TIME_CONFLICT`의 `conflict_slot_id`로 기존 모임 제목·시간을 조회해 표시. "Swap and join" → `p_swap=true` 재호출, "Keep my table". 성공 토스트 "Swapped to this table".
- **인수 조건**
  - Given 겹치는 일정 1개, When 교체하면, Then 기존 참가는 `cancelled`, 새 참가는 `joined`이고 두 모임의 미터가 모두 갱신된다.
  - Given `MULTIPLE_CONFLICTS`, `HOST_CANNOT_SWAP`, `ALREADY_CHECKED_IN_ELSEWHERE`, When 받으면, Then 각 문구가 보이고 기존 일정은 그대로다.
  - Given 교체 중 대상 모임이 마감(`SLOT_FULL`), When 결과를 받으면, Then 기존 일정이 유지된 상태로 문구가 보인다(롤백 확인 통합 테스트).

### JT-210 나가기 흐름
- **상태** Done · **선행** JT-207 · **참조** 04 S3 취소 버튼, 02 2.4
- **범위** "Leave this table"(Destructive) → 확인 시트. `cancel_deadline` 이후면 늦은 취소 경고 추가. 호스트면 "Another guest will become host" 안내. 응답 두 형태(`late_cancel`, `slot_cancelled`) 처리. 토스트 "You left this table".
- **인수 조건**
  - Given 마감 전, When 나가면, Then 경고 없이 처리되고 `late_cancel=false`다.
  - Given 마감 후, When 확인 시트를 열면, Then "Leaving now counts as a late cancellation and lowers your reliability score."가 보인다.
  - Given 혼자 남은 호스트, When 나가면, Then `slot_cancelled=true`를 받고 모임이 취소됐다는 안내 후 피드로 이동한다.
  - Given 체크인한 참가자, When 화면을 보면, Then 나가기 버튼이 없다(서버도 `NOT_JOINED`).
- **결정됨** 시작 후 나가기는 막지 않는다(G8, 13절 D-9). 체크인 전까지 허용하고 늦은 취소로 안내한다.

### JT-211 상세의 SNS 영역과 공개 토글
- **상태** Done · **선행** JT-207, JT-104 · **참조** 04 S3 SNS 영역, 02 2.7~2.8, 01 BR-16
- **범위** `get_slot_social_links` 결과만 표시. 플랫폼별 URL 생성기(`lib/social/url.ts`, DB에 URL 저장 안 함). 외부 이동 안내("You're leaving JoinTable") 후 새 창. 참여 전 토글은 `join_slot(p_share_social)`, 참여 후 토글은 `set_social_sharing`. SNS 미연결이면 토글 비활성 + "Add an account in Me".
- **인수 조건**
  - Given 8개 플랫폼과 ID, When URL을 생성하면, Then 플랫폼별 기대 URL과 같다(단위 테스트). LINE·KakaoTalk·WeChat처럼 공개 프로필 URL이 없으면 ID 복사로 대체한다(7절 I-9).
  - Given 비로그인, When 상세를 보면, Then SNS 영역에 계정이 없고 배지만 보인다.
  - Given 시작 후, When 공개를 켜려 하면, Then 토글이 비활성이고 끄기는 가능하다(`NOT_JOINED_OR_STARTED` 대응).
  - Given SNS 미연결, When 화면을 보면, Then 토글이 비활성이고 서버 호출이 없다(G6).

---

### JT-212 나가기·교체·호스트 이탈 정책 반영 (D-9)
- **상태** Done · **선행** JT-209, JT-210, JT-405, JT-902 · **참조** 01 7절 G7·G8·G12·G21, 02 2.3·2.4·6절, 04 S3 교체 대화상자
- **범위** 마이그레이션 `20270106000000_leave_swap_rules.sql`: `join_slot_core` 교체 늦은 취소(G7), `slot_maintenance` 호스트 불참 `host_code` 모임 처리(G12), 공용 승계 `promote_next_host()`(G21, `leave_slot`·`admin_set_user_suspension_core`·`delete_account`), 차감값 `late_cancel_penalty()`. 교체 대화상자 늦은 취소 경고. G8은 현재 동작 유지(코드 변경 없음).
- **인수 조건**
  - Given 겹치는 일정의 `cancel_deadline`이 지남, When 교체하면, Then 기존 참가는 `late_cancel=true`, 매너 점수 −0.5이고 응답 `swap_late_cancel=true`. 합류가 실패하면 차감도 롤백된다.
  - Given 마감 전 겹침, When 교체하면, Then 늦은 취소가 아니다(`swap_late_cancel=false`).
  - Given 마감이 지난 겹침, When 교체 대화상자를 열면, Then 늦은 취소 경고가 보인다(`TIME_CONFLICT`에는 `conflict_late_cancel=true`).
  - Given 게스트가 먼저 체크인한 모임, When 호스트가 나가거나 정지·탈퇴되면, Then 가장 먼저 합류한 게스트(체크인 포함)가 호스트가 되고 모임은 취소되지 않는다.
  - Given 호스트가 끝까지 체크인하지 않은 `host_code` 모임, When 종료 후 크론이 돌면, Then `joined` 게스트는 `cancelled`(`late_cancel=false`, 차감 없음), 호스트는 `no_show`. 호스트가 체크인했거나 `venue_qr` 모임이면 미체크인 게스트는 그대로 `no_show`.
- **구현** pgTAP `leave_swap_rules.test.sql`, `swap.test.sql`(응답 형태). Vitest `join-flow.test.tsx`(경고 표시), `join-flow-server.test.ts`.

## 5. E3 모임 개설

### JT-301 호스트 인증 게이트
- **상태** Done · **선행** JT-102 · **참조** 04 S4 게이트, 01 BR-15
- **범위** "Host a table" 진입 시 본인 인증 상태(`social_links` 중 `verified_*`, `identity_verifications` 본인 행)를 확인해 없으면 게이트 화면. `HOST_VERIFICATION_REQUIRED`를 받아도 같은 화면. "Go to verification" → `/me/trust`.
- **인수 조건**
  - Given `unverified` SNS만 있는 사용자, When "Host a table"을 누르면, Then 게이트가 보이고 1단계로 넘어가지 않는다. (D-21로 바뀜: JT-310부터 미인증 SNS도 1단계가 열리고, SNS도 본인 인증도 없을 때만 게이트)
  - Given `verified_manual` SNS 사용자, When 누르면, Then 1단계가 열린다.
  - Given 게이트에서 인증을 마치고 돌아오면, When 다시 시도하면, Then 의도(`create`)가 보존되어 1단계가 열린다.

### JT-302 개설 1~2단계: 카테고리와 장소
- **상태** Done · **선행** JT-301 · **참조** 04 S4, 01 5절
- **범위** 풀스크린 시트, "Step N of 5". 1단계: `enabled` 카테고리. 2단계 탭: Partner places / Confirmed places(상시 허용 `curated` 장소 + 내 미사용 승인 요청의 장소) / Request a place(`allow_non_partner_venue`인 카테고리만). 장소 목록은 `allowed_venue_types`로 필터, 배지·도보 시간 표시.
- **인수 조건**
  - Given `dining_drink`, When 2단계를 보면, Then "Request a place" 탭이 없다(카테고리 값으로 판단, 이름 분기 없음).
  - Given `dining_meal`, When 2단계를 보면, Then 세 탭이 모두 있다.
  - Given 장소 목록, When 렌더링하면, Then 카테고리의 `allowed_venue_types` 밖 장소는 나오지 않는다.

### JT-303 개설 3단계: 시간
- **상태** Done · **선행** JT-302 · **참조** 01 3절·3.1, 04 S4
- **범위** 날짜 + 30분 단위 시간. 선택 범위는 카테고리 `rules.min_lead_hours` ~ `max_lead_hours`(비제휴 흐름은 `non_partner_rules`). 승인 요청 장소면 승인 시간대 안으로 제한. `latest_end_local` 반영. 값은 코드에 박지 않는다.
- **인수 조건**
  - Given 제휴 다이닝(3h~72h), When 선택기를 열면, Then 지금부터 3시간 미만과 72시간 초과 시간은 고를 수 없다.
  - Given 카테고리 `rules`를 DB에서 바꾸면, When 다시 열면, Then 범위가 바뀐다(배포 없음).
  - Given 승인 시간대 18:00~21:00, When 선택하면, Then 그 범위 밖은 비활성이다.
  - Given 모든 시간, When 표시하면, Then Asia/Seoul 기준이고 첫 노출에 "Seoul time" 보조 문구가 한 번 보인다.

### JT-304 개설 4단계: 인원, 옵션, 확장 필드
- **상태** Done · **선행** JT-303 · **참조** 04 S4, 02 1.5, CLAUDE.md 10절
- **범위** min/max 스테퍼(카테고리 기본값, `2 ≤ min ≤ max ≤ 12`, 승인 요청이면 최대 인원 제한). Women only(여성 호스트만 활성), Prefer similar ages, SNS 공개 토글(미연결이면 비활성), 언어, 제목, 메모. `details` Zod 스키마 맵(카테고리 코드 키). Phase 1 카테고리는 빈 스키마.
- **인수 조건**
  - Given 남성 호스트, When 화면을 보면, Then Women only 토글이 비활성이고 사유가 보인다.
  - Given `min=5, max=4`, When 다음을 누르면, Then Zod가 막고 입력 옆에 문구가 보인다.
  - Given `details` 스키마 맵, When 키 목록을 검사하면, Then 모든 카테고리 코드에 스키마가 있다(없으면 테스트 실패).

### JT-305 개설 5단계: 확인과 생성
- **상태** Done · **선행** JT-304 · **참조** 04 S4, 02 2.2
- **범위** 요약, "Free cancel until {start − 2h}", 자동 취소 안내(`confirm_hours_before` 사용, 비제휴는 3시간 전 안내). `create_slot` 호출. 오류 코드별로 해당 단계로 돌아가 입력 옆 문구. `VENUE_APPROVAL_REQUIRED`는 S4b로. 성공 시 "Table created" → 상세.
- **인수 조건**
  - Given 정상 입력, When "Host this table"을 누르면, Then 모임이 생기고 상세로 이동하며 상태는 `open`, 미터는 1자리 찬 상태다.
  - Given `START_TOO_SOON`(+`min_lead_hours`), When 받으면, Then 3단계로 돌아가 "{hours}시간" 값이 채워진 문구가 보인다. `START_TOO_FAR`, `END_TOO_LATE`, `APPROVAL_OUT_OF_RANGE`, `VENUE_BUSY`, `TIME_CONFLICT`도 같은 방식으로 각 단계로 돌아간다.
  - Given 버튼 연속 탭, When 처리하면, Then RPC는 한 번만 호출된다.

---

### JT-310 개인 호스트 자격과 배지 (D-21)
- **상태** Done · **선행** JT-301, JT-305 · **참조** 01 BR-15·G22, 02 2.2 `create_slot`, 04 S4 게이트·S3 호스트 영역
- **범위** 호스트 자격을 "SNS 연결 1개 이상(미인증 포함) 또는 본인 인증"으로 넓힌다(새 마이그레이션, `is_trust_verified`는 배지용으로 유지하고 자격 판정 함수를 새로 둔다). 게이트 문구를 "SNS 주소를 입력하면 열 수 있어요"로 바꾸고, 카드·상세·명단의 호스트에 "확인됨"/"계정 미확인" 배지(en·ko). 코드 확인·X 연결·신분증은 배지를 올리는 경로로 그대로 둔다. `host_trust_required` 값의 의미를 02·03에 맞춰 고친다.
- **인수 조건**
  - Given 미인증 SNS만 있는 사용자, When 테이블을 열면, Then 개설되고 호스트에 "계정 미확인" 배지가 보인다.
  - Given SNS도 본인 인증도 없는 사용자, When 열면, Then `HOST_VERIFICATION_REQUIRED`(문구는 "SNS 주소를 먼저 입력하세요")로 막힌다.
  - Given 호스트가 수동 인증을 통과하면, When 카드를 다시 보면, Then 배지가 "확인됨"으로 바뀐다.
  - Given 여성으로 온보딩한 미확인 호스트, When 여성 전용 모임을 열면, Then 개설되고 "계정 미확인" 배지가 보인다(D-21e).
- **결과** 마이그레이션 `20270111000000_host_qualification.sql`: `can_host(uuid)`(service role만, SNS 연결 또는 본인 인증), `create_slot_core`·`request_venue_slot_core`의 5번 검사만 `can_host`로 교체(나머지 본문 동일). `is_trust_verified`는 확인 배지 뜻으로 남긴다. 앱: `loadHostAccess`·장소 요청 게이트가 미인증 SNS도 센다, 게이트 문구 "Add a social account to host"/"Add an account", 신뢰 화면 세 가지 자격 문구(`isVerifiedHost`), `TrustBadge kind="unverified"`("Account not verified", 중립색)를 카드 호스트·상세 명단 호스트에 표시. 테스트: pgTAP `host_qualification.test.sql`(자격·여성 전용·장소 요청·명단 배지), 권한 카탈로그, Vitest(게이트·배지·카드·자격 판정), E2E `host-gate`·`trust`·`admin-social-verifications` 갱신.

### JT-311 호스트 링크 공개 (D-21)
- **상태** Done(2027-01-02) · **선행** JT-310, JT-211 · **참조** 01 BR-16, 02 `get_slot_social_links`, 03 3.4
- **범위** 호스트의 SNS(개인)·점포 주소(점포)를 로그인 사용자에게 합류 전에도 항상 보여 준다(호스트의 모임별 공개 토글 제거. 게스트 토글은 유지). Women Only 모임의 비참가 비여성 비공개 규칙(BR-16)은 유지한다. 링크는 "외부 사이트로 이동" 표시와 함께 새 창. 비로그인은 보이지 않는다(D-2).
- **인수 조건**
  - Given 로그인 사용자와 SNS가 있는 호스트, When 합류 전 상세를 보면, Then 호스트 링크가 보인다.
  - Given 비로그인 방문자, When 상세를 보면, Then 호스트 링크가 보이지 않는다.
  - Given 게스트가 공개를 켜지 않았으면, When 다른 게스트가 보면, Then 그 게스트 SNS는 보이지 않는다.
- **결과** 마이그레이션 `20270112000000_host_links_public.sql`: 트리거 `participants_host_always_shares`가 호스트 참가 행의 `share_social`을 항상 true로 두고(개설·승계·공개 끄기·연결 삭제 모두), `get_slot_social_links`는 호스트 계정을 토글과 관계없이 로그인 사용자에게 돌려준다(Women Only·차단 규칙 유지, 게스트는 상호 공개 그대로). 앱은 개설 4단계 토글과 검토 줄을 안내 문구로 바꾸고, 상세와 Me 내 일정 카드에서 호스트에게는 토글 대신 안내를 보인다. 점포 주소 공개는 점포 호스트(JT-312)에서 같은 규칙으로 붙인다. 테스트: pgTAP `host_links_public.test.sql`, Vitest(개설·상세·내 일정), E2E(`social.spec.ts` 호스트 공개 끔 상태로 합류 전 열람, `create-who.spec.ts`).

### JT-312 점포 호스트 (D-21)
두 번에 나눈다(2027-01-02): JT-312a(전환, 주소 검사, 자기 점포 개설, 주소 링크, "계정 미확인" 배지), JT-312b(운영자 점포 목록, 제휴 장소 연결·해제와 감사 기록, "제휴 점포" 배지). 결정 D-21f·g·h.
- **상태** JT-312a Done · JT-312b Done · **선행** JT-310, JT-807 · **참조** 01 BR-25·G22, 02 2.16·3.21, 03 3.4
- **범위** 일반 계정을 Me에서 점포 호스트로 전환(D-21a)하고 자기 점포에서만 연다(D-21b). 점포 주소 입력(허용 도메인 검증: 구글 지도, 네이버 지도, 카카오맵, https 홈페이지. 주소는 RPC로만 저장, 서버에서 URL을 다시 파싱). 운영자가 제휴 장소에 점포 계정을 연결하면 "제휴 점포" 배지, 아니면 "계정 미확인". 운영자 화면에서 점포 호스트 목록과 연결·해제(감사 기록).
- **인수 조건**
  - Given 허용 도메인이 아닌 주소(예: `http://`, 단축 URL), When 저장하면, Then 거절된다.
  - Given 허용 도메인 주소를 저장한 점포 계정, When 테이블을 열면, Then 개설되고 "계정 미확인" 배지와 주소 링크가 보인다.
  - Given 운영자가 제휴 장소에 연결한 점포 계정, When 카드를 보면, Then "제휴 점포" 배지가 보인다. (JT-312b)
- **결과(JT-312a)** 마이그레이션 `20270113000000_store_hosts.sql`: 장소 유형 `hotel`·`guesthouse`, 장소 출처 `store`(좌표 없이, `owner_user_id`, 동시 1개), 식사·주점 카테고리의 `allowed_venue_types`에 두 유형 추가. 표 `store_hosts`(본인 행 SELECT만). `store_url_kind`(허용 도메인, 단축 URL 거절), `save_store_host`·`remove_store_host`·`get_slot_host_store`, `can_host`에 점포 추가, `create_slot`은 남의 점포를 `VENUE_INVALID`로 막고 자기 점포를 비제휴 흐름에서 뺀다, 탈퇴 시 점포를 닫는 트리거. 앱: Me "Store hosting" 카드와 시트, 게이트 선택지, 개설 "Your store" 탭, "Host's store" 장소 배지, 상세 시트의 점포 주소 줄. 운영자 화면: 장소 유형 이름에 호텔·게스트하우스 추가(확인된 장소 폼은 카테고리 허용 유형을 그대로 쓴다), 제휴 장소 폼은 `admin_save_venue`가 받는 7종만(`PARTNER_VENUE_TYPES`). 검증: pgTAP `store_hosts.test.sql`, Vitest(주소 규칙, 스키마, 시트, 탭, 배지, 상세), E2E `store-host.spec.ts`.
- **결과(JT-312b)** 결정 D-21i·j·k(2027-01-02). 마이그레이션 `20270114000000_store_partner_link.sql`: `store_hosts.partner_venue_id`(유일, 1대 1)·`linked_at`, `admin_link_store`·`admin_unlink_store`(service role만, 02 3.21), 연결하면 자기 장소를 닫고 해제하면 다시 연다(자기 장소에 예정 모임이 있으면 `STORE_HAS_TABLES`), `is_trust_verified`에 제휴 점포 포함, `slot_roster.store_partner`(마지막 컬럼), 정책 `venues.read_own_store`(주인은 닫힌 자기 점포를 읽는다). 앱: 운영자 메뉴 "Stores"(`/admin/stores`, `/admin/stores/[id]`: 연결·해제, 감사 `store.link`·`store.unlink`), "Partner store" 배지(카드, 상세 호스트 행), Me 카드의 연결된 장소 줄과 확인된 호스트 줄, 개설 Your store 탭에 연결된 제휴 장소(개설 목록은 `active`만), 장소 요청의 호스트 자격 확인에 점포 포함. 검증: pgTAP `store_partner_link.test.sql`, Vitest(`admin-stores`, 배지, 탭, Me 카드, 신뢰 요약), E2E `admin-stores.spec.ts`(연결 → QR 체크인 모임 개설 → 배지 → 해제).

### JT-313 장소 직접 입력 모임 (D-21)
- **상태** Done · **선행** JT-310 · **참조** 01 BR-19·20·21, G16, 04 S4 2단계
- **범위** 개인 호스트가 장소 이름·주소를 입력해 개설(`venues.source='user_added'` 또는 슬롯 칸, 마이그레이션에서 결정). 허용 카테고리는 `dining_meal`·`dining_drink`(D-21d), 시간 규칙은 제휴 값과 같게(D-21c). 둘 다 카테고리 값으로 읽는다. 체크인은 `host_code`, 혜택 없음, 동시 1개. 카드·상세에 "제휴 장소가 아니에요" 안내와 장소 이름·주소. 입력 주소는 지도 검색 링크로만 연다.
- **인수 조건**
  - Given 허용 카테고리, When 장소 이름·주소로 개설하면, Then 모임이 `host_code`로 만들어지고 안내가 보인다.
  - Given 허용되지 않은 카테고리, When 시도하면, Then 거절 코드가 온다(새 코드는 02·i18n에 추가).
  - Given 이 모임의 참가자, When 체크인하면, Then 호스트 코드로만 되고 혜택이 발급되지 않는다.
- **결과(JT-313)** 결정(2027-01-02): 모임마다 장소 행, 주소는 로그인 사용자에게만, 지도 링크는 구글 지도 검색. 마이그레이션 `20270115000000_free_venue_tables.sql`: `activity_categories.allow_free_venue`(식사·주점 켬), 장소 출처 `user_added`(좌표 없이, 주인=호스트, `venues.address`는 빈 값), 표 `user_added_places`(주소, 클라이언트 접근 없음), `create_free_venue_slot`(02 2.2a, 새 코드 `FREE_VENUE_NOT_ALLOWED`), `get_slot_place_address`(02 2.2b), `create_slot_core`가 남의·이미 쓴 직접 입력 장소를 `VENUE_INVALID`로 막고 제휴 시간 규칙을 쓴다. 앱: 개설 2단계 Your own place 탭(`src/lib/slot/free-place.ts`), 장소 배지 "Not a partner place", 상세의 안내와 로그인 사용자용 주소·구글 지도 링크. 테스트: pgTAP `free_venue.test.sql`, Vitest `free-place.test.ts`·개설 흐름·마법사·배지, E2E `free-venue.spec.ts`.

## 6. E4 내 일정 · 체크인 · 혜택

### JT-401 내 일정 (`/my`)
- **상태** Done · **선행** JT-210 · **참조** 04 S5
- **범위** Upcoming / Past. 카드: 시작 시각, 남은 시간, 상태, 체크인 버튼(활성 조건: `confirmed`/`full` + 시작 30분 전~종료, 비활성이면 "Check-in opens at 18:00"), SNS 공개 토글, Leave. Past: 완료·취소·no-show. 상단에 "Place requests" 영역 자리(JT-702).
- **인수 조건**
  - Given `open` 상태 모임, When 시작 20분 전에 보면, Then 체크인 버튼이 비활성이고 "Check-in opens once the table is confirmed." 문구가 보인다.
  - Given 확정 모임, When 시작 30분 전이 되면, Then 새로고침 없이 버튼이 활성화된다(클라이언트 타이머).
  - Given 노쇼 처리된 모임, When Past를 보면, Then "No-show" 상태로 보인다.

### JT-402 QR 서명 모듈
- **상태** Done · **선행** JT-005 · **참조** CLAUDE.md 9절, docx 5장 Step 5
- **범위** `lib/qr/`(server-only): 페이로드 `venue_id + HMAC 서명` 생성·검증, `venue_secrets.qr_secret` 사용(service role). 상수 시간 비교. 키 교체를 고려한 버전 필드(선택).
- **인수 조건**
  - Given 올바른 페이로드, When 검증하면, Then `venue_id`를 반환한다.
  - Given 서명 한 글자 변조 또는 다른 장소 키로 서명한 페이로드, When 검증하면, Then 실패한다.
  - Given 클라이언트 번들, When 검사하면, Then `lib/qr`이 포함되지 않는다.
- **범위 밖** 매장용 QR 인쇄물 생성 화면(JT-807).

### JT-403 QR 체크인 (`venue_qr`)
- **상태** Done · **선행** JT-401, JT-402 · **참조** 04 S5, 02 3.1
- **범위** 카메라 스캔 화면(권한 거부 안내 포함). Route Handler: 세션 사용자 확인 → 서명 검증 → 장소가 슬롯 장소와 같은지 → `slots.checkin_method='venue_qr'` 확인 → `perform_check_in`(service role). 성공 화면(JT-406). 사용자·슬롯별 rate limit.
- **인수 조건**
  - Given 다른 장소의 QR, When 스캔하면, Then 체크인되지 않고 장소 불일치 문구가 보인다.
  - Given `host_code` 슬롯, When QR로 시도하면, Then 서버가 거부한다.
  - Given 정상 스캔, When 처리되면, Then 참가 상태가 `checked_in`이고 `verified_visits`가 1 늘어난다.
  - Given 이미 체크인, When 다시 스캔하면, Then `ALREADY_CHECKED_IN`으로 성공 화면이 다시 보인다.
  - Given 카메라 권한 거부, When 스캔을 열면, Then "Allow camera access to scan the table's QR code"와 설정 안내가 보인다.
- **결정** rate limit 저장소는 Postgres(D-16, 02 3.7). QR 인식은 BarcodeDetector + jsQR. QR 내용은 페이로드만(URL 아님).

### JT-404 체크인 코드 발급 (호스트)
- **상태** Done · **선행** JT-401 · **참조** 04 S5 host_code, 02 2.9
- **범위** 확정된 `host_code` 슬롯의 호스트에게만 "Show check-in code" 노출(G9). 6자리 큰 글씨, 10분 카운트다운, "New code".
- **인수 조건**
  - Given 확정 전 슬롯, When 호스트가 보면, Then 버튼이 없다.
  - Given 코드 발급 후 "New code", When 이전 코드로 참가자가 입력하면, Then `INVALID_CODE`다.
  - Given 10분 경과, When 화면을 보면, Then 카운트다운이 0이고 새 코드 발급을 안내한다.

### JT-404b 호스트 자동 체크인 (`host_code`)
- **상태** Done · **선행** JT-404 · **참조** 02 2.9, 01 BR-07·BR-22
- **결정** `host_code` 모임의 호스트는 체크인 코드를 받는 순간 본인도 체크인한다(A안). 코드는 위치가 아니라 "호스트에게 받았다"만 증명하므로 직접 입력·별도 버튼과 증명 효과가 같고, 참가자가 오지 않아도 현장에 온 호스트가 노쇼가 되지 않는다. 부풀리기 방지는 BR-22가 그대로 맡는다.
- **범위** `issue_checkin_code`가 같은 트랜잭션에서 `perform_check_in(호스트)`를 부르고 `host_checked_in`을 함께 돌려준다(새 마이그레이션). 호스트 체크인이 안 되는 경우(확정 전, 이미 체크인)에도 코드 발급은 성공. 내 일정 카드에서 호스트에게는 창이 열리면 "Check in" 대신 코드 버튼만, 시트에 "You're checked in too."
- **인수 조건**
  - Given 확정된 `host_code` 모임의 호스트, When 코드를 받으면, Then 호스트 참가 상태가 `checked_in`이다.
  - Given 확정 전 모임, When 코드를 받으면, Then 코드는 발급되고 호스트는 `joined` 그대로다.
  - Given `min=2`, When 호스트 다음 게스트 1명이 코드로 체크인하면, Then 둘 다 `verified_visits`가 1 늘어난다(BR-22).

### JT-405 체크인 코드 입력 (참가자)
- **상태** Done · **선행** JT-404 · **참조** 02 2.10, 01 G10
- **범위** 숫자 키패드 6칸 입력 → 서버 Action에서 rate limit 확인 후 `check_in_with_code`. `RATE_LIMITED` 문구. `host_code` 방문 인증 안내("Your visit counts once {n} people have checked in.").
- **인수 조건**
  - Given 같은 사용자·슬롯에서 정해진 횟수(예: 1분 5회) 초과, When 다시 시도하면, Then RPC를 호출하지 않고 "Too many attempts. Wait a minute and try again."이 보인다.
  - Given `min=4`이고 내가 첫 체크인, When 성공하면, Then 방문 인증 안내가 보이고 `verified_visits`는 늘지 않는다. 4번째 체크인 순간 앞선 3명도 +1 된다(통합 테스트, BR-22).
  - Given `venue_qr` 슬롯, When 코드 입력을 시도하면, Then `CHECKIN_METHOD_MISMATCH` 문구가 보인다.

### JT-406 체크인 성공 화면과 혜택 카드
- **상태** Done · **선행** JT-403 · **참조** 04 S5, 05 6.7 BenefitCard
- **범위** "You're checked in" + "N of M checked in" + 혜택 카드(locked / active / used). active에서 "Show to staff" 전체 화면(혜택 문구 다국어, 초 단위 현재 시각). 체크인 인원은 실시간 갱신.
- **인수 조건**
  - Given 체크인 인원이 `min_checked_in` 미만, When 카드를 보면, Then "Check in with N more people to unlock this benefit."이다.
  - Given 기준 충족, When 다른 참가자가 체크인하면, Then 내 카드가 active로 바뀐다(본인 `benefit_redemptions` 재조회).
  - Given 사용 완료, When 카드를 보면, Then "Used at 19:12"이고 "Show to staff"가 없다.
- **결정** 체크인 인원 실시간 갱신은 `slots.checked_in_count`(새 마이그레이션, 트리거가 갱신) + 기존 slots Realtime 구독. 주기적 재조회는 쓰지 않는다.

### JT-407 직원 확인과 혜택 사용 처리
- **상태** Done · **선행** JT-406 · **참조** 02 3.2, docx Step 5
- **범위** 직원 PIN 검증(`venue_secrets.staff_pin_hash`, 서버) → `redeem_benefit`(service role). PIN 시도 rate limit.
- **인수 조건**
  - Given 올바른 PIN, When 확인하면, Then `redeemed_at`이 기록되고 화면이 used로 바뀐다.
  - Given 같은 혜택, When 다시 확인하면, Then `ALREADY_REDEEMED_OR_INVALID` 문구가 보인다.
  - Given 틀린 PIN 연속 입력, When 한도를 넘으면, Then 잠시 잠긴다.
- **메모** 구현하면 JT-903의 M4 시나리오(`e2e/scenarios/m4-meet.spec.ts`)에 혜택 사용 처리 단계를 이어 붙인다.
- **결정** D-14: 참가자 화면("Show to staff")에 직원이 장소 PIN을 입력한다(별도 직원용 화면·계정 없음).
- **결과** 서버 액션 `redeemBenefitAction` → `src/lib/check-in/redeem.ts`(내 미사용 발급 행 확인 → rate limit → PIN 해시 비교 → `redeem_benefit`, 02 3.2 앱 계층). PIN 해시는 `loadStaffPinHash`(`venue-secret.ts`, service role)로만 읽는다. rate limit 사용자·장소별 5분 5회 + 장소별 10분 30회(`RATE_LIMITS.staffPin` `staffPinVenue`, 시작값). 화면은 04 S5 JT-407 메모. 마이그레이션 없음. 테스트: Vitest `redeem-benefit.test.ts`(흐름·잠금·로그에 PIN 없음), `check-in-success.test.tsx`(PIN 칸·문구), E2E `check-in-success.spec.ts`(성공·다른 탭 재확인·연속 오입력 잠금), M4 시나리오에 사용 처리 단계.

---

## 7. E5 신뢰 인증 · 프로필

### JT-501 신뢰 인증 화면 (`/me/trust`)
- **상태** Done · **선행** JT-104 · **참조** 04 S6
- **범위** SNS 계정 목록(상태 표시, "Unverified accounts don't count for hosting"), 추가·수정(ID 변경 시 인증 초기화 안내)·삭제(`remove_social_link`, 모든 공개 해제 안내). 본인 인증 상태(휴대폰, ID). "Who can see my accounts" 설명.
- **인수 조건**
  - Given `verified_oauth` 계정의 ID를 바꾸면, When 저장하면, Then 상태가 "Not verified"로 바뀐다.
  - Given 마지막 SNS 연결을 삭제하면, When 내 참가 행을 확인하면, Then 모두 `share_social=false`다.
  - Given `unverified` 계정만 있으면, When 화면을 보면, Then 호스트 자격이 없다는 문구가 보인다. (D-21로 바뀜: JT-310부터 "열 수 있어요, 인증 전까지 계정 미확인" 문구)
- **결정** Verify 버튼은 인증 흐름(JT-502~504)이 생길 때 붙이고, 이 항목에서는 상태만 표시한다.

### JT-502 SNS 수동 인증 요청
- **상태** Done · **선행** JT-501 · **참조** docx 7-1, 04 S6, 02 2.15
- **범위** "Verify" → 앱이 안내 코드를 발급 → 사용자가 소개란에 잠시 기재 → 확인 요청 → 운영자 큐(JT-806).
- **결정(D-12, 사용자 확인)** 제출물은 코드뿐이고 운영자가 공개 프로필에서 직접 확인한다(캡처·파일 저장 없음). 코드는 7일 유효, 처리 목표는 확인 요청 후 24시간, 결과는 인앱 + 이메일(거절은 사유 코드). JT-806과 함께 구현.
- **인수 조건**
  - Given 요청 제출, When 운영자가 승인하면, Then 연결이 `verified_manual`이 되고 화면이 "Verified"와 호스트 자격 문구를 보인다.
- **결과** 마이그레이션 `20261229000000_social_verification.sql`: 표 `social_verification_requests`(본인 SELECT만), `request_social_verification`·`submit_social_verification`(02 2.15), `upsert_social_link`가 계정 ID 변경 시 열린 요청을 취소, 새 알림 `social_verification_approved`·`_rejected`(이메일 포함). 공개 프로필 주소를 만들 수 없는 LINE·KakaoTalk·WeChat은 대상이 아니다(`UNSUPPORTED_PLATFORM`, 화면은 안내). `/me/trust` 계정 행에 Verify·Checking·거절 사유·만료 표시와 코드 시트(`src/components/trust/manual-verify.tsx`). 만료는 시각으로만 판단한다(크론 없음). 테스트: pgTAP `social_verification.test.sql`, Vitest `trust-status`·`social-accounts`·`notifications-view`·`social-url`, E2E `admin-social-verifications.spec.ts`(사용자 요청부터 운영자 승인·거절까지).

### JT-503 SNS OAuth 인증
- **상태** Done · **선행** JT-501 · **참조** docx 7-1, 02 3.19, 04 S6
- **범위** 지원 플랫폼별 OAuth 콜백 → 계정 ID 일치 확인 → `verified_oauth`.
- **결정(D-6)** OAuth는 **X만**. 저장된 계정 줄에서만 시작하고, 로그인한 X 계정이 저장된 ID와 다르면 거부(저장된 ID는 바꾸지 않음). X 계정에도 코드 수동 확인은 대안으로 남긴다.
- **인수 조건**
  - Given 미인증 X 계정과 서버의 X 설정, When 신뢰 인증 화면을 열면, Then 그 줄에 "Verify with X"와 대안 "Use a code instead"가 보인다. 설정이 없으면 코드 방식만 보인다.
  - Given X에 같은 계정으로 로그인, When 콜백이 오면, Then 계정이 `verified_oauth`가 되고 열린 수동 요청은 취소되며 화면이 "Your account is verified."를 보인다.
  - Given 다른 X 계정으로 로그인, When 콜백이 오면, Then 인증하지 않고 저장된 ID도 바꾸지 않으며 불일치 안내를 보인다.
  - Given state가 다르거나 쿠키가 없거나 그사이 다른 사용자로 로그인, When 콜백이 오면, Then X에 코드를 보내지 않고 실패 안내를 보인다.
- **결과** 마이그레이션 `20270104000000_social_oauth.sql`: `verify_social_oauth`(service role, 02 3.19), `oauth_verification_platforms()`. `mark_social_verified`는 계정 ID를 확인하지 않아 쓰지 않는다. 라우트 `GET /api/social/oauth/[platform]/start`·`callback`(PKCE S256, httpOnly 쿠키 10분, 토큰은 사용자 이름을 읽은 뒤 폐기하고 저장하지 않음), `src/lib/social/oauth/`(`platforms.ts` `providers.ts` `flow.ts`), `src/components/trust/oauth-verify.tsx`. 환경변수 `X_CLIENT_ID` `X_CLIENT_SECRET`. 오류 코드 `ACCOUNT_MISMATCH`. 테스트: pgTAP `social_oauth.test.sql`, Vitest `social-oauth`(제공자·state·세션·로그) `social-accounts`(버튼). 실제 X 로그인은 앱 등록 후 스테이징에서 확인한다(E2E 없음: 외부 로그인 화면).

### JT-504 본인 인증(휴대폰·신분증) 연동
- **상태** Done · **선행** JT-501 · **참조** 04 S6, 02 3.20, CLAUDE.md 9절
- **범위** 외부 사업자 화면으로 이동, 완료 웹훅에서 서명 검증 후 결과(방법, 사업자, 시각)만 `identity_verifications`에 저장. 원본 정보 저장 금지, 로그에 개인정보 금지.
- **결정(D-5)** 사업자는 Veriff(신분증·여권 + 셀피). 휴대폰 본인 인증은 MVP에서 뺀다.
- **인수 조건**
  - Given 미인증 사용자와 서버의 Veriff 설정, When "Verify your ID"를 누르면, Then 서버가 세션을 만들어 기록하고 Veriff 화면으로 이동한다. 설정이 없으면 버튼 대신 준비 중 안내.
  - Given 서명이 맞는 `approved` 결정 웹훅, When 받으면, Then `identity_verifications`에 `id_document`·`veriff`만 저장되고 호스트 자격이 생긴다. 본문의 신원 정보는 저장·로그하지 않는다.
  - Given 서명이 틀린 웹훅, When 받으면, Then 401이고 DB를 건드리지 않는다.
  - Given 거절·다시 찍기 결정, When 화면을 열면, Then 사유 문구와 "Try again"이 보인다.
- **결과** 마이그레이션 `20270105000000_identity_verification.sql`: 표 `identity_verification_sessions`, `start_identity_verification`·`record_identity_decision`(service role, 02 3.20), 탈퇴 시 세션 삭제 트리거. `src/lib/identity/`(`veriff.ts` `flow.ts` `actions.ts`), 웹훅 `POST /api/identity/veriff/webhook`, `src/components/trust/identity-verify.tsx`, 휴대폰 줄 제거와 호스트 자격·개설 게이트 문구 변경. rate limit `identity:start`(1시간 5회). 환경변수 `VERIFF_API_KEY` `VERIFF_SHARED_SECRET` `VERIFF_BASE_URL`. 테스트: pgTAP `identity_verification.test.sql`, Vitest `identity-verification`(세션·서명·웹훅·로그·상태). 실제 Veriff 화면과 웹훅은 계약·설정 후 스테이징에서 확인한다(E2E 없음: 외부 화면).

### JT-505 내 프로필 (`/me`)
- **상태** Done · **선행** JT-103 · **참조** 04 1절·S10, 02 7절 프로필
- **범위** 표시 이름, 언어, 사용 언어 수정(허용 컬럼만). 성별·국적·연령대는 읽기 전용 + "고객지원으로 변경" 안내. 차단 목록 진입(JT-603). 로그아웃.
- **인수 조건**
  - Given 성별 항목, When 화면을 보면, Then 수정 컨트롤이 없고 안내 문구가 있다.
  - Given 표시 이름 변경, When 저장하면, Then `users.display_name`만 update된다.
- **결정** 성별·국적·연령대 변경은 고객지원 메일(서버 환경변수 `SUPPORT_EMAIL`, mailto에 제목만, 없으면 문구만). 표시 이름은 앞뒤 공백 제거 후 1~30자, 제어 문자 없음을 앱과 DB CHECK(`users_display_name_valid`) 둘 다에서 검사하고, 가입 시 이름은 `normalize_display_name()`으로 정리한다. 마이그레이션 `20261220000000_display_name_rules.sql`, pgTAP `profile.test.sql`. 로그아웃은 브라우저 세션 종료 후 Tables로.

---

## 8. E6 알림 · 신고 · 차단 · 리뷰

### JT-601 알림 센터 (`/notifications`)
- **상태** Done · **선행** JT-009 · **참조** 04 S7
- **범위** 본인 `notifications` 조회 + Realtime 구독. 타입별 문구·이동 경로(04 S7 표). 읽지 않음 표시(indigo 점 + 굵은 제목), 개별 읽음·"Mark all as read"(`read_at`만 갱신). 탭바 미읽음 배지. 빈 상태.
- **인수 조건**
  - Given 04 S7 표의 8개 타입, When 각각 렌더링하면, Then 문구와 이동 경로가 표와 같다. 알 수 없는 타입은 일반 문구로 표시되고 화면이 깨지지 않는다.
  - Given 모임이 확정되면, When 알림 화면을 열어 두고 있으면, Then 새 알림이 실시간으로 맨 위에 나타난다.
  - Given "Mark all as read", When 누르면, Then 내 알림의 `read_at`만 채워진다.
- **해소(I-7)** `reminder`는 `slot_maintenance` 5단계가 만든다(아래 I-7 리마인더).
- **결정(구현 중 기본안)** `venue_request_approved`는 `/slots/new`로 이동. `slot_unconfirmed`의 인원은 현재 모임 값으로 계산. 최근 50개만 표시.

### JT-602 신고
- **상태** Done · **선행** JT-207 · **참조** 04 S8, 02 7절 신고
- **범위** `⋯` 메뉴와 참가자 행에서 여는 시트. 사유 7종(DB CHECK 값과 매핑, `sns_misuse` 포함), 자유 입력(선택), "Send report" → `reports` insert. 완료 후 "Block this person" 제안.
- **인수 조건**
  - Given 사유 미선택, When 화면을 보면, Then "Send report"가 비활성이다.
  - Given 제출, When `reports`를 확인하면, Then `reporter_id`가 본인이고 상태가 `new`다.
  - Given 본인 아닌 `reporter_id`로 insert 시도, When 실행하면, Then RLS가 막는다(JT-007에 포함).
- **결정** "Block this person" 제안은 JT-603에서 차단 확인과 함께 붙인다. `reports` 클라이언트 INSERT를 사용자 입력 칸으로만 좁히고(`status`는 항상 `new`) `detail`을 500자로 제한(마이그레이션 `20261219000100_reports_insert_columns.sql`, pgTAP `reports.test.sql`).

### JT-603 차단과 차단 목록
- **상태** Done · **선행** JT-602 · **참조** 04 S8, 01 BR-10
- **범위** "Block {first name}?" 확인 → `blocks` insert. Me의 차단 목록에서 해제(delete).
- **인수 조건**
  - Given A가 B를 차단, When B가 A가 참가 중인 모임에 참여하면, Then `NOT_AVAILABLE`이고 사유가 드러나지 않는다.
  - Given 차단 관계, When 상세의 SNS 영역을 보면, Then 상대 계정이 보이지 않는다.
  - Given 차단 해제, When 다시 참여하면, Then 참여된다.
- **결정** 차단은 사람 신고를 보낸 뒤에만 제안한다(04 S8). 목록 이름은 새 읽기 RPC `list_my_blocks`(first name만, 마이그레이션 `20261219000200_list_my_blocks.sql`, pgTAP `blocks.test.sql`). 목록 화면은 `/me/blocks`, Me에는 링크 한 줄.

### JT-604 리뷰(상호 평가)
- **상태** Done · **선행** JT-401
- **범위** 종료 후 "How was your table?" 별점 + 태그, 참가자별, 건너뛰기. 매너 점수 반영 규칙 포함.
- **결정(D-10)** 체크인한 사람끼리 종료 후 7일 안에, 대상마다 1회. 매너 점수는 별점별 소폭 가감(5 +0.2 ~ 1 −0.5, 예시값). 태그는 긍정 5 + 부정 3. 개별 리뷰는 작성자만 읽는다(받은 사람이 읽던 RLS를 좁힘). 마이그레이션 `20261219000300_reviews.sql`, pgTAP `reviews.test.sql`, 01 BR-24, 02 2.13·2.14.

### I-7 리마인더
- **상태** Done · **선행** JT-601, JT-605, JT-901 · **참조** 01 BR-09, 02 3.8·6절, 04 S7
- **결정(사용자 확인)** 확정(`confirmed`/`full`) 모임의 참여 중(`joined`) 참가자(호스트 포함)에게 시작 2시간 전에 한 번. 2시간 전이 지난 뒤 확정·합류해도 시작 전이면 보낸다. 미확정 모임에는 보내지 않는다(자동 취소될 수 있음). 인앱 + 이메일. "체크인 오픈" 알림은 만들지 않고 리마인더 문구에 체크인 안내를 넣는다. 보낸 리마인더는 모임이 취소되거나 나가도 그대로 두고, 링크는 My.
- **인수 조건**
  - Given 90분 뒤 시작하는 확정 모임, When 크론이 돌면, Then `joined`인 호스트·게스트만 `reminder`를 받는다(체크인한 사람, 취소한 사람 제외). 3시간 뒤 시작, 미확정, 이미 시작한 모임은 받지 않는다.
  - Given 이미 리마인더를 받은 사람, When 크론이 다시 돌거나 나갔다가 다시 합류하면, Then 두 번 받지 않는다.
  - Given 리마인더, When 알림 화면이나 메일로 보면, Then "{title} starts at 18:30. Check in at the place from 30 minutes before."(서울 시각)가 보이고 My로 이동한다.
- **결과** 마이그레이션 `20261231000000_slot_reminders.sql`(`reminder_lead()`, `notifications_reminder_once`, `slot_maintenance` 5단계, `email_notification_types()`에 `reminder`). pgTAP `slot_reminders.test.sql`. 문구는 `notifications.types.reminder`(시작 시각은 `values.start`).

### JT-605 이메일 알림
- **상태** Done · **선행** JT-601
- **범위** 확정, 자동 취소, 호스트 승계, 장소 요청 결과를 이메일로도 보낸다. Apple 숨김 이메일 대응.
- **결정(D-4)** 발송은 Resend(HTTP API, 새 라이브러리 없음). pg_cron이 1분마다 pg_net으로 앱 라우트(`/api/cron/email`, 비밀값은 Vault)를 호출하고 앱 서버가 보낸다. 수신은 기본 켜짐, Me 토글과 원클릭 해제로 끈다. 메일 언어는 저장한 앱 언어(`users.locale`), 없으면 en. 마이그레이션 `20261219000400_email_notifications.sql`, pgTAP `email_notifications.test.sql`, 02 3.8(운영 설정 포함). Apple 숨긴 이메일은 Apple에 보내는 도메인 등록이 필요하다(02 3.8 4번).

---

## 9. E7 비제휴 장소 요청

### JT-701 장소 요청 시트 (S4b)
- **상태** Done · **선행** JT-302 · **참조** 04 S4b, 02 2.11, 01 BR-19·BR-23
- **범위** 장소 이름(필수), 주소·링크, 희망 시각("Request by" 표시), 인원, 메모(개인정보 금지 안내). `request_venue_slot`. 안내 문구(공유 범위, 결제). 같은 지역·시간의 제휴 장소 2~3곳 대안 표시.
- **인수 조건**
  - Given 희망 시작이 24시간 안, When 제출하면, Then `REQUEST_TOO_SOON`(+시간 값) 문구가 시간 입력 옆에 보인다.
  - Given 처리 중 요청 2건, When 제출하면, Then `TOO_MANY_REQUESTS` 문구와 요청 목록 링크가 보인다.
  - Given 길이 초과 입력, When 제출하면, Then Zod가 먼저 막는다(서버 `INVALID_INPUT`도 매핑).
  - Given `dining_drink`, When `/slots/request`에 직접 들어오면, Then 진입할 수 없다는 안내가 보인다(`NON_PARTNER_NOT_ALLOWED`).
- **결정** 대안은 같은 지역(숙소면 도보 시간순)의 제휴 장소 3곳(영업시간 데이터가 없어 시간 필터 없음) + "Host at a partner place". 보낸 뒤에는 같은 화면이 완료 상태("See my requests" → `/my`, 카드는 JT-702)로 바뀐다. 카테고리는 `?category=<code>`. 04 S4b 구현 메모.

### JT-702 내 장소 요청 카드
- **상태** Done · **선행** JT-701, JT-401 · **참조** 04 S4b 요청 상태 표, 05 RequestStatusPill
- **범위** My 상단 "Place requests". 상태별 표시·행동(04 표), 승인 요청은 남은 시간 표시와 "Host a table here"(S4로, 장소 선택됨). 거절 사유 문구 6종과 대안. `cancel_venue_request`(승인 후 취소면 "We'll let the restaurant know").
- **인수 조건**
  - Given 6가지 상태, When 카드를 렌더링하면, Then 표의 문구·행동과 같다.
  - Given 거절 사유 6종, When 렌더링하면, Then en·ko 문구가 있다.
  - Given 사용된 승인 요청, When "Cancel request"를 찾으면, Then 없다(`REQUEST_NOT_CANCELLABLE`도 매핑).
- **결정** 진행 중 요청은 항상, 끝난 요청은 14일까지(최대 10개). "Host a table here"는 `/slots/new?request=<id>` 링크까지만 두고, 장소 미리 선택과 승인 범위 제한은 JT-703에서 한다. 04 S4b 구현 메모.

### JT-703 승인 요청으로 개설
- **상태** Done · **선행** JT-702, JT-305 · **참조** 01 BR-19·BR-20, 02 2.2 검사 13
- **범위** "Host a table here" → 2단계 Confirmed places에서 해당 장소 선택 상태로 시작. 시간·인원 범위를 승인값으로 제한. 확인 화면에 비제휴 규칙(3시간 전 자동 취소) 안내.
- **인수 조건**
  - Given 승인 요청, When 개설에 성공하면, Then 요청 카드가 "Table created"로 바뀌고 같은 요청으로 다시 개설할 수 없다(불변식 11).
  - Given 승인 범위 밖 값이 서버에 도달하면, When 처리하면, Then `APPROVAL_OUT_OF_RANGE` 문구와 함께 범위가 표시된다.
  - Given 개설된 비제휴 슬롯, When 체크인 방식을 확인하면, Then `host_code`다(BR-21).
- **결정** 쓸 수 없는 `?request=`(형식 오류, 사용·취소·만료)는 1단계에서 안내 문구를 보이고 일반 개설로 이어 간다. 확인 화면에 호스트 코드 체크인과 승인 1회 사용 안내를 더한다. 04 S4 구현 메모.

---

## 10. E8 운영자 (`/admin`)

> 운영자 역할 방식(D-3)은 JT-801에서 정했다: `operators` 표(단일 역할) + TOTP 2단계 인증 필수 + 감사 로그. 운영자 Action은 모두 `runOperatorAction`(`src/lib/admin/guard.ts`)을 거친다. 부여·회수 절차는 `docs/09-operators.md`.

### JT-801 운영자 역할과 `/admin` 가드
- **상태** Done · **선행** JT-007 · **구현** 마이그레이션 `20261222000000_operators.sql`(02 3.10), `src/lib/admin/`, `src/proxy.ts`, `/admin` `/admin/mfa` `/forbidden`, E2E `e2e/admin.spec.ts`, pgTAP `operators.test.sql`
- **범위** 역할 판별, 서버 측 가드(모든 `/admin` 라우트와 Server Action), 데스크톱 우선 표 레이아웃, 운영자 전용 오류 코드 문구. 감사 로그(누가, 언제, 무엇을).
- **인수 조건**
  - Given 일반 사용자, When `/admin` 또는 운영자 Action을 직접 호출하면, Then 403이다.
  - Given 운영자 행동, When 실행하면, Then 감사 로그가 남는다.
- **결과** 일반 사용자·비로그인은 `/admin` 하위 모든 화면이 상태 403(주소 유지, `no-store`), 화면이 아닌 요청도 403. 운영자 Action은 권한이 없으면 실행하지 않고 `FORBIDDEN`. 운영자는 2단계 인증(aal2) 전에는 `/admin/mfa`로만 가고, 코드 검증은 서버가 사용자별 5분 5회로 제한한다. 회수(`revoked_at`)하면 바로 403. 운영자 행동은 결과(성공·오류 코드)와 함께 `admin_audit_log`에 남고 `/admin` 첫 화면 표에 보인다(첫 행동: 2단계 인증 로그인 `session.mfa_verified`). 운영자 전용 오류 코드 문구 추가(I-12 해소).
- **바뀐 구조** 사용자 화면은 route group `src/app/[locale]/(app)/`(앱 셸·탭바), 운영자 화면은 `src/app/[locale]/admin/`(넓은 레이아웃, 탭바 없음). 주소는 그대로다.

### JT-802 신고 큐
- **상태** Done · **선행** JT-801 · **범위** `reports` 목록, 상태 변경(`new` → `reviewing` → `resolved`/`dismissed`), 관련 모임·사용자 링크.
- **결정(사용자 확인)** 단계 건너뛰기 허용(`new`에서 바로 종결), 종결 후 `reviewing`으로 다시 열기 가능. 처리 메모는 `reports.resolution_note`(운영자만, 신고자 비공개). 사람은 표시 이름 + 짧은 id, 누르면 그 사람 관련 신고만 거른다. 모임은 기존 상세(`/slots/[id]`)로 연결.
- **결과** 마이그레이션 `20261223000000_report_handling.sql`, `admin_set_report_status`(02 3.11), `/admin/reports`·`/admin/reports/[id]`, 운영자 메뉴. 동시 처리는 화면에서 본 상태를 함께 보내 `REPORT_STALE`로 막는다. 상태 변경은 감사 로그 `report.set_status`. 신고자에게 처리 결과 알림은 범위 밖(필요하면 별도 항목). 모임 링크는 JT-804부터 운영자 모임 화면(`/admin/tables/[id]`)으로 열려 취소·완료된 모임도 볼 수 있다.

### JT-803 사용자 정지·해제
- **상태** Done · **선행** JT-801 · **범위** `users.is_suspended` 토글. 정지 사용자는 개설·참여가 `PROFILE_INCOMPLETE`로 막힌다(사유 비노출).
- **결정(사용자 확인)** 정지하면 시작 전 모임에서 자동으로 뺀다(호스트면 `leave_slot`처럼 승계 또는 취소, 늦은 취소 패널티 없음). 서버 코드는 `PROFILE_INCOMPLETE` 그대로, 앱은 이미 온보딩한 사용자면 온보딩 시트 대신 일반 안내("정지"라는 말 없음). 사유와 이력은 새 표 `user_suspensions`(사유 필수, 운영자만). 화면은 `/admin/users/[id]`(신고 큐·상세에서 연결) + 정지 중인 사용자 목록 `/admin/users`(id로만 열기).
- **결과** 마이그레이션 `20261224000000_user_suspension.sql`, `admin_set_user_suspension`(02 3.12), `/admin/users`·`/admin/users/[id]`, 운영자 메뉴 "Users". 자기 자신은 정지할 수 없고(`CANNOT_SUSPEND_SELF`), 같은 상태로는 바꾸지 않는다(`ALREADY_SUSPENDED`·`NOT_SUSPENDED`, 동시 처리도 여기서 막힌다). 해제는 플래그만 되돌린다. 감사 로그 `user.suspend`·`user.unsuspend`(사유 내용은 넣지 않는다). 개설·장소 요청 화면과 합류 버튼은 정지된 사용자에게 `errors.accountRestricted` 안내를 보인다. 정지 대상에게 알림은 보내지 않는다. 처리 중인 장소 요청은 그대로 남는다(운영자가 JT-805 화면에서 거절).

### JT-804 모임 강제 취소
- **상태** Done · **선행** JT-801 · **참조** 01 S9·G18
- **범위** 서버 전용 RPC(예: `admin_cancel_slot`)를 새 마이그레이션으로 추가. 슬롯 `cancelled` + 참가자 `joined` → `cancelled`(시간대 점유 해제) + 알림. 02·03 문서 갱신.
- **인수 조건**
  - Given 확정 모임, When 강제 취소하면, Then 불변식 5를 만족하고 참가자 전원이 같은 시간대에 다른 모임에 참여할 수 있다.
- **결정(사용자 확인)** 종료 전 모임은 진행 중이어도 취소할 수 있고, 이미 체크인한 참가자는 `checked_in`으로 둔다(방문 기록·혜택 유지). 새 알림 `slot_cancelled`(인앱 + 이메일, 사유 없는 일반 문구). 운영자는 사유 코드(`venue_unavailable` `safety` `host_request` `other`)와 메모(필수)를 남기고 새 표 `slot_cancellations`에 기록한다. 화면은 `/admin/tables`(예정·진행 중 모임 목록, id로 열기)와 `/admin/tables/[id]`.
- **결과** 마이그레이션 `20261225000000_slot_force_cancel.sql`, `admin_cancel_slot`(02 3.13), 운영자 메뉴 "Tables". 인수 조건은 pgTAP `slot_force_cancel.test.sql`(진행 중 확정 모임 취소 후 호스트·게스트가 같은 시간대 모임에 합류, 불변식 검사)로 확인. 신고 큐·상세, 사용자 상세, 감사 기록의 모임 링크가 운영자 모임 화면으로 바뀌어 취소·완료된 모임도 열린다(JT-802의 한계 해소). 감사 로그 `slot.cancel`(사유 코드, 신고 연결 여부. 메모 내용은 넣지 않는다). 비제휴 승인 요청으로 만든 모임을 취소해도 점포 통지는 운영 절차다(09 10절).

### JT-805 장소 요청 처리와 비제휴 장소 등록
- **상태** Done · **선행** JT-801 · **참조** 02 3.4~3.6, 01 G14·G15·G17, 09 13절
- **범위** 요청 대기열, `set_venue_request_contacting`, `resolve_venue_request`(승인 시 장소·시간대·인원, 거절 시 사유). `curated` 장소 등록. 승인 후 취소된 요청 목록(점포 통지용, G14).
- **결정(D-13, 사용자 확인)** 활성 운영자 누구나 처리한다(가져간 사람이 기록되고 다른 운영자가 마무리할 수 있다). 점포 확인은 앱 밖 전화로 하고 결과만 기록한다(점포 연락처 저장 안 함). 처리 목표는 접수 후 12시간(넘긴 요청 강조). 운영자 알림은 없고 대기열 화면과 운영자 첫 화면 건수로 본다.
- **결과** 마이그레이션 `20261228000000_venue_request_admin.sql`: `resolve_venue_request`·`set_venue_request_contacting`이 DB에서도 활성 운영자를 확인(`NOT_OPERATOR`, G15 해소), 새 `admin_save_curated_venue`(유형은 비제휴 허용 카테고리의 `allowed_venue_types`에서 읽는다, 상시 허용이면 최대 인원 필수, QR 키 없음, 02 3.6). 운영자 메뉴 "Place requests"(`/admin/requests` 보기 7종, `/admin/requests/[id]` 확인 시작·승인·거절·확인된 장소 추가), 운영자 첫 화면 요약(처리할 요청, 12시간 지남, 점포에 알릴 취소). 감사 로그 `venue_request.*`·`venue.create_curated`·`venue.update_curated`(이름·주소·메모 없음). 테스트: pgTAP `venue_request_admin.test.sql`(시드 고정 장소 외에는 자체 데이터), `v2_2.test.sql`은 운영자 행을 넣어 호출하도록 고침, Vitest `admin-venue-requests.test.ts`, E2E `admin-venue-requests.spec.ts`(대기열 강조·순서, 확인 시작, 장소 추가 후 승인, 거절, 점포 통지 목록, axe). M6 시나리오의 서버 스크립트 승인도 운영자 행을 넣고 호출한다.

### JT-806 SNS 수동 인증 큐
- **상태** Done · **선행** JT-801, JT-502 · **참조** 02 3.16, 09 14절
- **결과** `admin_resolve_social_verification`(service role, 활성 운영자 재확인, 승인 시 `verified_manual`, 거절 시 사유 4종). 운영자 메뉴 "Social checks"(`/admin/verifications` 보기 4종, `/admin/verifications/[id]` 공개 프로필 열기·승인(확인 칸 필수)·거절), 운영자 첫 화면 요약(확인할 요청, 24시간 지남). 감사 로그 `social_verification.approve`·`.reject`(계정 ID·코드 없음). 테스트: pgTAP `social_verification.test.sql`, Vitest `admin-social-verifications.test.ts`, E2E `admin-social-verifications.spec.ts`(대기열 강조·순서, 승인 후 호스트 자격, 거절 사유와 재요청, 회원 403, axe).

### JT-807 제휴 매장·혜택·QR 관리
- **상태** Done · **선행** JT-801, JT-402
- **범위** 제휴 장소·혜택(다국어 JSONB) CRUD, `max_concurrent_slots`, 직원 PIN 설정(해시 저장), 테이블 QR 인쇄용 이미지·PDF 생성.
- **결정(사용자 확인)** 쓰기는 운영자용 DB 함수(`admin_*`, 활성 운영자 재확인)로 한다. 삭제는 없고 장소·혜택은 비활성화로 숨긴다. QR 서명 키 재발급을 두되 이전 인쇄물이 무효가 된다는 확인 칸을 거친다. 직원 PIN은 숫자 6자리(반복·연속 거부), Node 내장 scrypt 해시만 저장한다. QR 이미지는 `qrcode-generator`(의존성 없음, MIT)로 SVG를 만들고, PDF는 인쇄 화면에서 브라우저의 'PDF로 저장'으로 만든다(PDF 라이브러리 없음).
- **결과** 마이그레이션 `20261226000000_venue_admin.sql`(`admin_save_venue` `admin_rotate_venue_qr` `admin_set_staff_pin` `admin_save_benefit`, 02 3.14), 운영자 메뉴 "Places"(`/admin/venues`, `/admin/venues/new`, `/admin/venues/[id]`, 인쇄 `/admin/venues/[id]/qr`), 내려받기 `GET /api/admin/venues/[id]/qr`. 대상은 제휴 장소만이다(비제휴 등록은 JT-805). 숨긴 장소에는 새 모임을 열 수 없고 잡힌 모임은 진행된다. 혜택 기간은 서울 날짜(종료일 포함). 감사 로그 `venue.*`·`benefit.*`(이름·문구·PIN 없음). 테스트: pgTAP `venue_admin.test.sql`, Vitest `admin-venues.test.ts`(생성한 QR을 jsQR로 읽어 서명 페이로드와 대조), E2E `admin-venues.spec.ts`. PIN 검증 함수(`verifyStaffPin`)의 실제 사용·시도 제한은 JT-407(완료).

### JT-809 숙소 등록·로비 QR
- **상태** Done · **선행** JT-801, JT-101 · **참조** 02 3.15, 09 12절, 10 1절
- **범위** 숙소 추가·수정·숨김, 로비 QR(`/?h=<code>`) 내려받기(SVG)·인쇄(PDF)·코드 재발급. 파일럿 체크리스트(9.4) 점검에서 나온 항목.
- **인수 조건**
  - Given 운영자, When 숙소를 추가하면, Then DB가 만든 무작위 로비 코드가 생기고 상세 화면에 로비 링크와 QR이 보이며, 그 링크로 들어온 손님의 피드 머리에 "Near {hotel}, {area}"가 보인다.
  - Given 이름을 바꾸거나 숨기면, When 손님이 로비 링크로 들어오면, Then 바뀐 이름이 바로 보이거나(숙소 캐시 즉시 비움) 숙소 없이 피드가 열린다.
  - Given 코드를 재발급하면, When 이전 링크로 들어오면, Then 숙소 컨텍스트가 없고 새 링크는 동작한다.
  - Given 일반 회원, When 숙소 화면이나 내려받기 주소를 열면, Then 403이다.
- **결정(사용자 확인 전, 기본값으로 진행)** 로비 코드는 DB가 무작위로 만들고 운영자가 입력하지 않는다(`h-` + 16자). 재발급을 두되 확인 칸을 거친다. 인쇄 문구는 테이블 QR과 같이 영어·한국어. QR 주소의 기준은 서버 환경변수 `APP_URL`(없으면 화면에 설정 안내). 삭제는 없고 숨긴다. 도보 시간 입력은 JT-808.
- **결과** 마이그레이션 `20261227000000_hotel_admin.sql`(`admin_save_hotel` `admin_rotate_hotel_code`, 02 3.15), 운영자 메뉴 "Hotels"(`/admin/hotels`, `/admin/hotels/new`, `/admin/hotels/[id]`, 인쇄 `/admin/hotels/[id]/qr`), 내려받기 `GET /api/admin/hotels/[id]/qr`. 감사 로그 `hotel.*`(이름·주소 없음). 테스트: pgTAP `hotel_admin.test.sql`(시드에 의존하지 않음), Vitest `admin-hotels.test.ts`(로비 QR을 jsQR로 읽어 주소와 대조), E2E `admin-hotels.spec.ts`(손님 진입까지).

### JT-808 도보 시간 CSV 업로드
- **상태** Done · **선행** JT-801, JT-809 · **참조** 02 3.17, 09 12절
- **범위** `hotel_id, venue_id, minutes` CSV 검증 후 저장, 오류 행 보고.
- **결정(D-7, 사용자 확인)** 앱은 계산하지 않는다. 운영자가 지도 앱의 도보 경로 시간을 재서 CSV로 올린다(외부 API·키·새 라이브러리 없음). 숙소 하나 단위로 올리고, 저장하면 그 숙소의 값 전체가 파일 내용으로 바뀐다(파일에 없는 장소는 지움, 미리 보기에서 추가·변경·삭제 건수 확인). 값은 1~60분, 빈 칸은 도보 시간 없음. 상세의 지도 링크(지도 공급자)는 보류.
- **결과** 마이그레이션 `20261230000000_walk_time_admin.sql`(`walk_minutes` 1~60 CHECK, `admin_replace_walk_times`). 숙소 상세의 "Walk times": 지금 값, 양식 CSV 내려받기(`GET /api/admin/hotels/[id]/walk-times`, 같은 지역 장소 포함, 스프레드시트 수식 방지), 올리기 → 확인 → 저장, 피드 캐시 `master:walk` 즉시 갱신. 감사 로그 `hotel.walk_times`(건수만). CSV 파서는 라이브러리 없이 RFC 4180 따옴표 처리(`src/lib/admin/walk-times-csv.ts`). 테스트: pgTAP `walk_time_admin.test.sql`, Vitest `walk-times-csv`·`admin-walk-times`, E2E `admin-walk-times.spec.ts`(양식 내용, 오류 줄, 미리 보기·저장·감사, 회원 403, axe).

---

## 11. E9 운영 인프라 · 품질 · 출시

### JT-901 크론 등록과 실패 감시
- **상태** Done · **선행** JT-004 · **참조** 02 6절, 01 BR-09
- **범위** `jt-slot-maintenance`(5분) 등록 마이그레이션. 실패·지연 감시(최근 실행 시각 확인 쿼리 + 알림 경로).
- **인수 조건 (통합 테스트, 시간 조작)**
  - Given `confirm_deadline`을 지난 `open` 슬롯, When `slot_maintenance()`를 실행하면, Then 슬롯과 참가자가 모두 `cancelled`이고 `slot_auto_cancelled` 알림이 생긴다.
  - Given 종료된 `confirmed` 슬롯의 미체크인 참가자, When 실행하면, Then `no_show` 처리 후 슬롯이 `completed`다.
  - Given 만료 시각이 지난 장소 요청, When 실행하면, Then `expired`와 알림이 생긴다.
- **결정** 알림 경로는 헬스 체크 주소(`GET /api/health/cron`, 비정상이면 503)를 외부 업타임 모니터가 감시하는 방식. 이메일 발송 크론(`jt-email-dispatch`)도 같은 마이그레이션에서 등록하고 감시한다. 실행 기록은 7일만 보관. 02 3.9.

### JT-902 핵심 RPC 통합 테스트
- **상태** Done · **선행** JT-004 · **참조** 01 6절, docx 8.1
- **범위** 동시 참여(마지막 1자리에 2명), 교체 롤백, 호스트 이탈 승계, 재합류(UPSERT), 불변식 1~14 검사 헬퍼.
- **인수 조건**
  - Given 남은 자리 1, When 두 사용자가 동시에 `join_slot`하면, Then 정확히 1명만 성공하고 다른 1명은 `SLOT_FULL`이다.
  - Given 각 테스트 종료, When 불변식 검사를 돌리면, Then 모두 통과한다.
- **구현** `supabase/tests/helpers/invariants.psql`의 `tests.invariant_violations()`(불변식 1~5·7·9·11·12는 데이터로, 6·9(성별)·10·14는 클라이언트 권한으로 검사. 8·13은 동작 테스트가 맡는다). 각 파일이 `\ir`로 불러 끝에 검사하고, 범위는 그 트랜잭션에서 만든 모임이다. 직접 넣은 픽스처가 규칙을 일부러 건너뛰는 `v2_2`·`host_checkin`은 제외. 동시 합류는 `rpc_concurrency.test.sql`(dblink로 연결 2개, 로컬 Supabase 기본 비밀번호), 승계·재합류는 `rpc_core.test.sql`, 교체 롤백은 기존 `swap.test.sql`. 경계 사례 G21(체크인한 게스트만 남을 때 호스트 이탈)을 찾아 01 7절에 기록.

### JT-903 E2E 시나리오
- **상태** Done(M1~M6. 이후 마일스톤은 완료 시 추가) · **선행** 해당 기능 항목
- **범위** M1~M6 완료 신호 시나리오. 모바일 뷰포트, en·ko 각 1회.
- **구현** `e2e/scenarios/m1~m6-*.spec.ts`. 시나리오마다 en·ko 두 번 돌고, 문구는 `messages/*.json`을 next-intl `createTranslator`로 읽어 비교한다(`e2e/scenarios/support.ts`). 언어는 `NEXT_LOCALE` 쿠키로 정한다. 각 단계에 axe 검사를 둔다. 화면 밖 단계는 서버 스크립트로 대신한다: 호스트 SNS 인증(`verified_manual` 픽스처), 다른 사용자의 합류·체크인(사용자 클라이언트 RPC, `perform_check_in`), 운영자 승인(`resolve_venue_request`, service role). 개발 서버의 Next.js 오버레이가 하단 탭을 가리므로 시나리오에서만 숨긴다.
  - M1 호텔 QR → 소개 → 피드 맥락(쿠키) → 이메일 OTP 로그인 → 온보딩 → My. 진입 후 로그인한 사용자의 `current_hotel_id`는 채우지 않는다(02 7절 그대로).
  - M2 실시간 좌석 표시 → 합류(안전 안내) → 시간 겹침 교체 → 상세에서 나가기.
  - M3 개설 5단계 → 다른 사용자 합류 → 호스트 화면 실시간 확정, 확정 알림 2건.
  - M4 QR 체크인으로 혜택 기준 도달 → 혜택 카드 발급 → 직원 PIN(틀림 → 맞음)으로 사용 처리, 호스트 코드 체크인.
  - M5 실시간 알림 배지 → 알림에서 상세 → 신고·차단 → 차단한 호스트 모임 합류 `NOT_AVAILABLE` → 차단 해제.
  - M6 장소 요청 → 운영자 승인 → My 요청 카드로 개설(호스트 코드, 1회용) → 요청 사용됨.
  - 시나리오가 찾은 결함: 개설 화면을 본 뒤 My 요청 카드의 "Host a table here"로 들어오면 앞 화면 상태(요청 탭)가 남아 있었다. `?request=`마다 단계를 새로 시작하도록 고침(`new-slot.tsx`).

### JT-904 접근성 점검
- **상태** Done · **선행** M2 이후 · **참조** 05 8절, 04 6절
- **범위** 주요 화면 axe 검사 자동화, 키보드·스크린리더 수동 점검표, 200% 확대, 대비 재확인.
- **구현** `e2e/a11y/screens.spec.ts`가 주요 화면·시트를 en·ko로 돌며 `e2e/support/a11y.ts`의 `expectAccessible`로 axe(WCAG 2.2 AA), `<html lang>`, 터치 영역 44px, 줄인 움직임, 200% 글꼴 확대 가로 스크롤, Tab 포커스 링을 본다. 토큰 대비는 `tests/tokens.test.ts`(글자 4.5:1, 입력 경계·포커스 링 3:1). 수동 점검표와 대비 결과는 `docs/07-accessibility.md`.
- **결정** 입력 경계 대비 부족(1.5:1) → 새 토큰 `--jt-border-strong`(#76857D)을 입력·선택 상자에만 쓴다. TableMeter의 ember 점선(약 2:1)은 같은 정보를 문구가 전하므로 그대로 둔다.
- **고친 것** 국가 검색 포커스 링, 200%에서 넘치던 카드 알약·알림 머리·신뢰 인증 계정 줄·장소 요청 날짜 줄(`fieldset` min-width)·개설 3단계 날짜 칩·개설 하단 버튼, My 카드 제목 링크 높이. 07 4절.

### JT-905 PWA와 성능
- **상태** Done · **선행** M2 이후
- **범위** manifest, 아이콘(워드마크 임시), 피드 SSR + 캐시. 웹푸시는 범위 밖.
- **인수 조건** Given 모바일 4G 프로파일, When 피드를 처음 열면, Then 목표 수치(LCP 등, 13절 D-18에서 확정) 안에 첫 카드가 보인다.
- **결정(D-18)** 첫 카드 2.5초 이하, LCP 2.5초 이하, CLS 0.1 이하. 모바일 4G 프로파일 = RTT 150ms, 내려받기 1.6Mbps, 올리기 750Kbps, CPU 4배 느리게(Lighthouse 모바일 기본 수준). PWA는 manifest와 아이콘만(서비스 워커 없음: 오래된 모임·로그인 화면이 캐시될 위험, 오프라인 배너는 이미 있음). 캐시는 마스터 데이터만.
- **구현**
  - 측정: `pnpm test:perf`(`playwright.perf.config.ts`, `perf/feed.perf.ts`). 운영 빌드(`next build` + `next start`)를 띄우고 Chrome 네트워크·CPU 제한을 건 새 브라우저 컨텍스트(빈 캐시)로 3번 재어 중앙값을 본다. 진입 두 가지: 첫 방문(`/`, 지역 선택), 숙소 QR(`/?h=`). 새 라이브러리 없음.
  - 설치: `public/manifest.webmanifest`, `public/icons/*`(임시 워드마크), `src/app/favicon.ico`를 `scripts/generate-pwa-assets.mjs`가 만든다(색은 globals.css 토큰, 이름·설명은 `messages`의 `meta`). `tests/pwa.test.ts`가 토큰·문구와 맞는지 본다. 레이아웃이 manifest·아이콘·apple-touch-icon·설명(로케일별)을 연결한다.
  - 캐시: 지역·숙소·도보 시간(02 7절 "피드 마스터 데이터 캐시").
- **측정 결과(로컬, 2026-12-20)** 첫 방문: 첫 카드 0.89초, LCP 1.25초(지역 선택 제목), CLS 0.001. 숙소 QR: 첫 카드 1.06초, LCP 1.41초("Near …" 문구), CLS 0.001. 로컬 DB라 Supabase까지의 왕복 시간은 빠져 있다. 배포 후 같은 프로파일로 다시 재서 여기에 적는다.

### JT-906 오류 모니터링과 로그 위생
- **상태** Done · **선행** JT-006
- **범위** 서버 오류 수집, 개인정보(이메일, 이름, SNS 계정, 국적) 마스킹, RPC 시스템 오류의 상세는 서버 로그에만.
- **결정(D-15)** 외부 도구 없이 구조화 로그(Vercel 로그). 수집은 서버만, 브라우저 오류는 수집하지 않는다.
- **구현** `src/lib/log`(한 줄 JSON, 허용 필드 목록, 값 가림), `src/instrumentation.ts`(`onRequestError`로 잡히지 않은 서버 오류), 기존 `console.*` 50곳을 `log`로 옮김, ESLint `no-console`(로그 모듈 밖). RPC 시스템 오류는 이름·사유·코드만 남고 사용자에게는 기본 문구. 규칙과 보는 법은 `docs/08-logging.md`.

### CI (GitHub Actions)
- **상태** Done · **참조** README "CI", 11 2절
- **구현** `.github/workflows/ci.yml`. `app`(lint, typecheck, Vitest, build, `check:bundle`, 가짜 공개 값)과 `db`(로컬 Supabase DB·Auth만 시작 → pgTAP → `db reset --no-seed` → pgTAP → `gen:types` 차이 없음)를 병렬로. 비밀값·새 라이브러리 없음. E2E는 넣지 않았다(로컬).
- **확인** 같은 단계를 새로 클론한 저장소에서 차례로 실행해 통과, actionlint 통과. GitHub에서의 첫 실행은 푸시 후 확인한다.
- **후속(E2E 워크플로, 사용자 결정: main 머지 + 수동)** `.github/workflows/e2e.yml`: main 푸시와 `workflow_dispatch`에서만. Chromium 설치 → 로컬 Supabase(studio·imgproxy·vector·logflare·edge-runtime·supavisor·postgres-meta·storage-api 제외) → `supabase status`의 로컬 키로 `.env.local` → `pnpm test:e2e` → 실패하면 `test-results/` 아티팩트(7일). 비밀값·새 라이브러리 없음. 같은 서비스 구성과 `CI=true`로 이 환경에서 전체를 돌려 확인했다.

### 약관·처리방침 화면과 버전 동의 (10 3번)
- **상태** Done(본문은 초안) · **참조** 04 S11, 02 2.1a
- **결정(사용자 확인)** 본문은 docx 요지로 쓴 초안 + "법무 검토 전" 표시, 모르는 항목은 빈 칸. 동의한 버전을 기록하고 버전이 바뀌면 합류·개설·장소 요청 전에 다시 동의(서버도 `TERMS_UPDATED`로 막음). 개설 5단계에 호스트 안내 문구만(체크 없음). 링크는 온보딩 동의 옆(시트 안에서 펼쳐 보기)과 알림 메일 하단.
- **인수 조건**
  - Given 비로그인, When `/terms`·`/privacy`를 열면, Then 초안 표시, 버전, 절이 보이고 axe 위반이 없다.
  - Given 온보딩 시트, When "Read the Terms"를 누르면, Then 시트 안에서 본문이 펼쳐지고 입력은 그대로다.
  - Given 동의한 버전이 현재와 다른 사용자, When 참여하면, Then 약관 동의 시트가 열리고, 두 항목에 동의하면 버전이 기록되고 참여가 이어서 된다. 개설 화면은 동의 안내 상태를 먼저 보인다.
  - Given 이전 버전 사용자, When `join_slot`·`create_slot`·`request_venue_slot`을 직접 부르면, Then `TERMS_UPDATED`. 다른 RPC는 막지 않는다.
- **결과** 마이그레이션 `20270101000000_legal_consent.sql`(`users.legal_version`, `legal_version()`, `accept_legal`, `legal_consent_outdated`, 세 RPC를 `*_core`로 이름을 바꾸고 같은 이름의 바깥 함수가 확인). pgTAP `legal_consent.test.sql`. 앱 `src/lib/legal/`, `src/components/legal/`, `/terms` `/privacy`. 기존 테스트 픽스처(온보딩 직접 설정)는 현재 버전을 함께 넣는다.
- **함께 고침** 바텀시트가 닫히며 부른 뒤로가기가 끝나기 전에 다른 시트가 열리면(첫 참여 안내 → 다른 시트) 새 시트가 닫히거나, 새 시트를 닫을 때 페이지를 벗어나던 문제. 닫히며 부른 뒤로가기가 끝난 뒤 새 시트가 기록을 쌓는다(`src/components/ui/bottom-sheet.tsx`).

### 탈퇴(익명화) (01 BR-14, G5, D-19)
- **상태** Done · **참조** 02 3.18, 04 S10
- **결정(사용자 확인)** Me 화면의 버튼으로 본인이 바로 탈퇴. 시작 전 모임은 BR-14대로 자동 정리(게스트 참가 취소, 호스트 모임 승계 또는 취소, 늦은 취소 아님, 처리 중 장소 요청 취소). 개인정보는 지우고 지난 참가·리뷰·신고·정지·감사 기록은 이름 없이 남긴다. 같은 이메일로 다시 가입하면 새 계정. 정지 중에는 앱에서 탈퇴할 수 없다(지원 문의).
- **인수 조건**
  - Given 로그인 사용자, When Me에서 확인 체크 후 "Delete my account", Then 개인정보 칸이 비고(`display_name='Traveler'`, `deleted_at`), 시작 전 모임에서 빠지고, 이 기기에서 로그아웃되며 다시 로그인할 수 없다.
  - Given 탈퇴한 사람의 이메일, When 다시 가입하면, Then 새 id의 계정이 생긴다.
  - Given 정지된 사용자, When 탈퇴하면, Then `ACCOUNT_SUSPENDED` 문구와 고객지원 링크, 아무것도 바뀌지 않는다.
  - Given 클라이언트(`anon`·`authenticated`), When `delete_account`를 부르면, Then 권한 오류(service role만).
- **결과** 마이그레이션 `20270102000000_account_deletion.sql`(`users.deleted_at`, `delete_account`, `list_my_review_targets`에서 탈퇴자 제외). pgTAP `account_deletion.test.sql`. 앱 `src/lib/account/`, `src/components/me/delete-account.tsx`. 처리방침 초안의 "Your choices"·"How long we keep it"에 탈퇴를 적었다(법무 검토 전, 버전은 그대로).
- **후속(운영자 표시)** 운영자 사용자 상세에 "Deleted" 상태·탈퇴일, 정지 폼 대신 안내. 탈퇴한 계정 정지는 DB가 `ACCOUNT_DELETED`로 막는다(마이그레이션 `20270103000000_suspension_deleted_guard.sql`, 02 3.12). 신고 큐·상세와 모임 목록·상세는 탈퇴한 사람의 이름 옆에 "Deleted" 꼬리표(`src/components/admin/person-name.tsx`). 장소 요청·SNS 인증 큐는 탈퇴 때 요청이 취소·삭제되므로 넣지 않았다.

### 9.4 파일럿 출시 체크리스트 (M7 완료 조건)

점검 결과(첫 점검 `bcdd6c3`, 재점검 2026-12-22 `57cca0a`. 근거와 담당별 남은 일): `docs/10-pilot-readiness.md`. 다섯 항목 모두 부분이다.

- [ ] 제휴 매장 지역당 5곳 이상 시드, 혜택·PIN·테이블 QR 배치 — 부분(관리 화면 JT-807, 숙소·로비 QR JT-809 완료. 실제 매장·숙소 데이터 남음. 혜택 사용 JT-407 완료)
- [ ] 13절의 Phase 1 필수 결정(D-1, D-2, D-8, D-11, 법무 항목) 확정 — 부분(D-1·D-2·D-8 기본값 유지로 결정, D-11·법무 남음)
- [ ] 약관·개인정보 처리방침·안전 고지 문구 en·ko 확정 — 부분(화면·링크·버전 동의는 완료(아래 "약관·처리방침 화면"), 법무 검토 전 초안. 본문 확정은 D-11)
- [ ] 크론 감시, 오류 모니터링, DB 백업 확인 — 부분(코드 완료, 배포 설정 남음. 순서는 `docs/11-deploy-checklist.md`)
- [ ] 스테이징에서 RPC·RLS 회귀 테스트 통과(docx 사용법 지침) — 부분(pgTAP를 시드와 분리해 시드 없는 DB에서도 통과. 스테이징 프로젝트를 만들어 실행하는 일이 남음, 10 5절)

---

## 12. 후속 (Later, 요청 없이 구현하지 않음)

| 항목 | 근거 |
|---|---|
| 대기 알림(정원 찬 모임에 자리 생김, G13) | 검토 |
| 지인 공유·SOS (Phase 1.5) | docx 7-4 |
| 투어·공연 전용 화면, 집결지 지도 핀, 카테고리별 `details` 폼 | Phase 2~4, `enabled` 전까지 금지 |
| 사용자 입력 자동 번역, 웹푸시, 채팅, 결제, 티켓 거래, 개설 후 시간 수정 | CLAUDE.md 13절 |
| 비제휴 주점의 운영자 승인 흐름 | G16(개인 호스트의 장소 직접 입력은 D-21로 JT-313) |
| 다크 모드 | 05 2절 |

---

## 13. 결정 대기 목록 (Blocked 항목과 연결)

`CLAUDE.md` 14절의 미결정 사항과 01의 G 항목을 백로그 기준으로 정리했다. 결정되면 이 표와 해당 항목의 상태를 함께 바꾼다.

| ID | 결정할 것 | 막히는 항목 | 출처 |
|---|---|---|---|
| D-1 | 다이닝 정원 최종값(min 4/max 6, min 3 실험) — **결정: 현재 기본값(min 4 / max 6) 유지** | 시드 값, 파일럿 | CLAUDE.md 14 |
| D-2 | 비로그인 사용자에게 보일 프로필 범위 — **결정: 현재 기본안(`slot_roster` 범위) 유지** | JT-204, JT-207 | docx 10장 #2 |
| D-3 | **결정됨(JT-801)** `operators` 표 단일 역할, TOTP 2단계 인증 필수, 감사 로그 | JT-801~808 | G3, 03 5절 |
| D-4 | **결정됨(JT-605)** 인앱 + 이메일(Resend, pg_cron → 앱 라우트) | JT-605 | CLAUDE.md 14 |
| D-5 | 본인 인증 사업자 — **결정: Veriff(신분증·여권 + 셀피). 휴대폰 본인 인증은 MVP에서 뺀다(JT-504)** | JT-504 | docx 10장 #14 |
| D-6 | SNS OAuth 지원 플랫폼 — **결정: X만. 저장된 계정 ID와 일치할 때만 인증(불일치 거부), 코드 수동 확인은 대안으로 유지(JT-503)** | JT-503 | docx 10장 #13 |
| D-7 | 지도 공급자, 도보 시간 산출 방식 — **결정(산출): 운영자가 지도 앱으로 재서 숙소 단위 CSV(전체 교체), 1~60분(JT-808). 지도 공급자·상세 지도 링크는 보류** | JT-808, 상세의 지도 링크 | docx 10장 #4 |
| D-8 | nonbinary·undisclosed 사용자의 Women Only 정책 — **결정: 현재 동작 유지(`female`만 합류·개설)** | 문구(JT-103, JT-206) | docx 10장 #3 |
| D-9 | 나가기·교체·호스트 이탈 한계 — **결정: G7 마감 뒤 교체는 늦은 취소, G8 시작 후 나가기는 지금처럼 허용(늦은 취소), G12 호스트 불참 `host_code` 모임의 게스트는 노쇼 제외(호스트만 노쇼), G21 체크인한 게스트에게도 승계(JT-212)** | JT-212 | 01 7절 |
| D-10 | **결정됨(JT-604)** 리뷰 RPC와 매너 점수 반영 규칙(G4). 패널티·가감 수치(G11)는 D-20으로 확정 | JT-604 | 01 7절 |
| D-11 | 법무 확인: 주류 혜택 표현, 호스트 역할, 개인정보 제3자 제공 문구 | 파일럿 | CLAUDE.md 14 |
| D-12 | SNS 수동 인증 요청의 저장 방식(테이블·RPC) — **결정: 코드만 제출, 운영자가 공개 프로필에서 확인(캡처 없음), 코드 7일, 처리 목표 24시간, 결과 인앱 + 이메일(JT-502·806, 09 14절)** | JT-502, JT-806 | 14절 I-6 |
| D-13 | 장소 요청 운영 절차(담당, 점포 연락 채널, 처리 목표 시간) — **결정: 활성 운영자 누구나, 점포 확인은 앱 밖 전화(결과만 기록), 접수 후 12시간, 운영자 알림 없이 대기열(JT-805, 09 13절)** | JT-805 | CLAUDE.md 14 |
| D-14 | 직원 확인 방식(참가자 화면에 직원이 PIN 입력 / 직원용 화면) — **결정: 참가자 화면에 직원이 PIN 입력(JT-407)** | JT-407 | 14절 I-8 |
| D-15 | 오류 모니터링 도구 — **결정: 외부 도구 없이 구조화 로그(Vercel 로그), 서버만 수집(JT-906)** | JT-906 | docx 2.1 |
| D-16 | 서버 rate limit 저장소(새 라이브러리·서비스 필요 여부) — **결정: Postgres `rate_limits` + `hit_rate_limit`(service role), 새 라이브러리 없음(JT-403)** | JT-403, JT-405, JT-407 | G10, CLAUDE.md 11 |
| D-17 | pnpm, Vitest, Playwright 확정 — **Vitest·Playwright 채택(JT-008)**, pnpm은 JT-001부터 사용 중 | JT-001 | CLAUDE.md 2 |
| D-20 | 매너 점수 값(G11) — **결정: 예시값을 파일럿 값으로 확정.** 늦은 취소 −0.5, 노쇼 −1.0, 리뷰 별점 5/4/3/2/1 → +0.2/+0.1/0/−0.2/−0.5. 노쇼 값도 `no_show_penalty()`로 모음(`20270110000000_manner_score_values.sql`, pgTAP `manner_score_values`). 점수는 아직 기록용이라 파일럿 데이터를 보고 조정 | slot_maintenance | 01 G11 |
| D-19 | 탈퇴 방식 — **결정: Me 버튼으로 본인이 바로, 시작 전 모임은 BR-14대로 정리, 개인정보 삭제·기록은 익명, 같은 이메일은 새 계정, 정지 중엔 불가(지원 문의)** | 탈퇴(아래 항목) | 01 BR-14, G5 |
| D-21 | 호스트 자격 단순화 — **결정(2027-01-02, CLAUDE.md 8·13절 반영): ① 개인 호스트는 SNS 주소만 입력해도 개설할 수 있고, 인증(`verified_*` 또는 본인 인증) 여부는 배지("확인됨"/"계정 미확인")로 구분한다. ② 점포 호스트(호텔, 게스트하우스, 음식점, 주점)는 홈페이지나 지도 주소를 직접 입력하면 개설할 수 있고, 운영자가 제휴 등록한 점포는 "제휴 점포" 배지. ③ 호스트의 SNS·점포 주소는 호스트가 되는 조건이며 로그인 사용자에게 합류 전에도 공개(게스트 SNS는 지금처럼 모임별 동의). ④ 개인 SNS는 플랫폼·계정 ID만 저장하고 링크는 앱이 만든다. 점포 주소는 허용 도메인(구글 지도, 네이버 지도, 카카오맵, https 홈페이지)만 저장. ⑤ 개인 호스트는 장소 제한 없이 장소 이름·주소를 직접 입력해 개설할 수 있고, 그 모임은 `host_code` 체크인이며 혜택이 없다.** 남는 위험(사칭, 사적 장소)은 배지와 신고로 대응하고 법무 확인(D-11 호스트 역할)에 추가한다. 세부 결정은 D-21a~e | JT-310~313 | 01 BR-15·16·19, G16, G22 |
| D-21a | 점포 계정 가입 방식 — **결정: 일반 가입 + 점포 전환.** 일반 사용자와 같은 로그인·온보딩(국적, 연령대, 성별, 성인 확인)을 거친 뒤 Me에서 점포 호스트로 전환하고 점포 이름·주소를 입력한다. 모임에는 담당자 본인이 참석하므로 여성 전용·성인 확인 규칙이 그대로 적용된다 | JT-312 | D-21 |
| D-21b | 점포 호스트의 장소 — **결정: 자기 점포에서만 연다.** 제휴 등록되지 않은 점포의 모임은 `host_code` 체크인, 혜택 없음. 운영자가 제휴 장소에 연결하면 지금처럼 장소 값(QR·혜택)을 따른다 | JT-312 | D-21 |
| D-21c | 장소 직접 입력 모임의 시간 규칙 — **결정: 제휴 값과 같게**(개설 시작 3시간 전까지, 최대 72시간 앞, 인원 미달 자동 취소 1시간 전). 값은 카테고리 데이터로 두고 코드에 박지 않는다 | JT-313 | D-21, BR-20 |
| D-21d | 장소 직접 입력 허용 범위 — **결정: 식사(`dining_meal`)와 주점(`dining_drink`) 모두.** 카테고리 값(예: `allow_free_venue`)으로 둔다. 제휴 아닌 주점 모임의 안전·주류 표현은 법무 확인(D-11)에 추가한다(G22) | JT-313 | D-21, G16 |
| D-21e | 미확인 호스트의 여성 전용 모임 — **결정: 허용.** 여성(`gender='female'`)으로 온보딩한 사용자는 인증이 없어도 연다. 게스트는 "계정 미확인" 배지로 판단한다. 성별 사칭 위험은 G22에 남긴다 | JT-310 | D-21, BR-9 |
| D-21f | 점포 호스트의 장소 — **결정(2027-01-02): 점포 전환 때 장소 행을 만든다.** `venues.source='store'`, 그 계정만 그 장소에서 열고 개설 목록에도 본인에게만 보인다. `host_code`, 혜택 없음. 운영자의 제휴 장소 연결은 JT-312b | JT-312 | |
| D-21g | 점포 유형 — **결정: 장소 유형에 `hotel`·`guesthouse`를 추가하고 카테고리 값(`allowed_venue_types`)으로 정한다.** 시작값은 식사·주점 모두 호텔·게스트하우스 허용 | JT-312 | |
| D-21h | 점포 계정의 개인 호스트 — **결정: 둘 다 허용.** 점포 계정도 다른 장소에서 개인 호스트처럼 연다(자격은 같은 `can_host`) | JT-312 | |
| D-21i | 제휴 장소에 연결된 점포의 장소 — **결정(2027-01-02): 제휴 장소로 바꾼다.** 연결하면 자기 점포 장소는 닫히고, Your store 탭에 연결된 제휴 장소가 보이며, 그곳 모임은 제휴 값(QR 체크인, 혜택)을 쓴다. 제휴 장소는 다른 호스트도 계속 쓴다. 해제하면 자기 장소가 다시 열린다 | JT-312b | |
| D-21j | "제휴 점포" 배지 범위 — **결정: 그 계정이 여는 모든 모임.** "계정 미확인" 대신 보이고 확인된 호스트(`is_trust_verified`)로 센다 | JT-312b | |
| D-21k | 점포와 제휴 장소 — **결정: 1대 1.** 제휴 장소 하나에 점포 계정 하나만 연결한다 | JT-312b | |
| D-18 | 성능 목표 수치 — **결정: 모바일 4G 프로파일에서 첫 카드 2.5초, LCP 2.5초, CLS 0.1 이하(JT-905)** | JT-905 | docx 8.1 |

---

## 14. 이 백로그를 쓰며 발견한 문서 간 불일치

구현 전에 확인이 필요하다. 해결되면 원본 문서를 고치고 이 표에서 지운다.

| ID | 내용 | 이 백로그의 처리 |
|---|---|---|
| I-1 | `00-overview.md`가 CLAUDE.md에 참조되지만 제공되지 않았다. `03-permissions.md`는 구현에서 정리해 썼다(JT-007, 2026-12-23) | 원본 03을 받으면 7절의 차이를 확인 |
| I-2 | 개설 최소 여유 시간: docx는 기본 2시간, 01·CLAUDE.md는 3시간(제휴 다이닝 3h~72h) | 01(SQL 기준)을 따름 |
| I-3 | 그룹 탭 노출: docx는 "enabled인 그룹만", 04는 "enabled 그룹이 2개 이상일 때만" | 04를 따름(Phase 1에서 탭 숨김) |
| I-4 | CLAUDE.md 8절은 `host_code`를 "투어·공연"으로 적었지만, 01 BR-21은 비제휴 다이닝도 `host_code` | 01을 따름. CLAUDE.md 문구 수정 권장 |
| I-5 | docx는 자동 취소를 "시작 1시간 전"으로만 설명, 01은 비제휴 3시간 전 | 01을 따름 |
| I-6 | 04 S6의 "운영자 수동 확인 요청"을 저장할 테이블·RPC가 01·02에 없다 | 해소: D-12 결정, `social_verification_requests`와 02 2.15·3.16(JT-502·806) |
| I-7 | 04 S7과 docx의 `reminder`(시작 2시간 전), "체크인 오픈" 알림을 만드는 서버 경로가 01·02에 없다(`slot_maintenance`에 없음) | **해소**: `slot_maintenance` 5단계(확정 모임, 시작 2시간 전, 인앱 + 이메일). 체크인 오픈 알림은 만들지 않고 리마인더 문구에 안내(6절 I-7 리마인더) |
| I-8 | 혜택 직원 확인 흐름이 04("Show to staff" 전체 화면)와 02(앱 서버가 PIN 검증)에서 어디서 PIN을 넣는지 정해지지 않았다 | 해소: D-14 결정(참가자 화면에 직원이 PIN 입력), JT-407 Done |
| I-9 | SNS 링크를 앱이 생성한다고 했지만 LINE, KakaoTalk, WeChat은 ID만으로 공개 프로필 URL을 만들 수 없는 경우가 있다 | JT-211에서 ID 복사로 대체해 구현(`lib/social/url.ts`). 공개 링크 방식이 정해지면 그 파일만 바꾼다. 확인 필요 |
| I-10 | 04 S2 카드 와이어프레임은 영어 문구 "3 of 6 seats taken"을, 05 6.1은 한국어 문구를 예시로 든다. 두 언어 키를 모두 만드는 것으로 해석 | JT-201에서 en·ko 둘 다 정의 |
| I-11 | 05 6.4 ProfileChip 예시 "방문 인증 4회" vs 04 S3 "4 verified visits": 같은 키의 en·ko로 해석 | 같음 |
| I-12 | 02의 `RpcErrorCode`에 운영자 전용 코드(`INVALID_DECISION` `INVALID_REASON` `INVALID_WINDOW` `REQUEST_NOT_OPEN` `INVALID_METHOD` `LINK_NOT_FOUND`)가 있지만 04 4절에 문구가 없다 | **해소(JT-801)**: en·ko 문구를 추가하고 동등성 테스트의 예외를 없앴다 |
| I-13 | 피드 조회 조건 `start_time > now()` 때문에 진행 중인 모임은 피드에서 사라진다. 참가자는 My에서만 본다 | 의도로 보고 그대로 둠. 확인 권장 |
