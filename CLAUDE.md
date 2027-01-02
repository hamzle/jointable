# JoinTable — CLAUDE.md

외국인 개별 여행자와 현지인이 제휴 장소에서 4~6명 소그룹 모임(slot)을 열고 합류하는 모바일 웹(PWA) 플랫폼.
MVP는 소셜 다이닝이며, 같은 구조 위에서 고궁·박물관·둘레길·K-pop 공연 동행으로 확장한다.

> 이 파일은 항상 읽힌다. 짧게 유지하고, 세부 내용은 `docs/`를 참조한다.
> `docs/`나 이 파일에 없는 규칙을 **임의로 정하지 말고 먼저 질문**한다. (아래 "미결정 사항" 참조)

## 1. 설계 원칙 (어기지 말 것)

1. **하나의 QR 진입, 하나의 신뢰 프로필, 여러 종류의 소그룹 활동.**
2. **활동 종류(카테고리)는 코드가 아니라 데이터다.** `activity_categories` 행이 정원·체크인 방식·허용 장소·최소 연령·호스트 인증 필요 여부·개설 규칙(`rules`)을 결정한다.
   - `if (category === 'dining_meal')` 같은 분기를 **금지**한다. 필요하면 카테고리 컬럼을 추가하고 그 값을 읽는다.
3. **모든 쓰기는 RPC(DB 함수)로만 한다.** `slots`, `participants` 등에 대한 클라이언트 직접 INSERT/UPDATE/DELETE 코드를 작성하지 않는다. 규칙 검증(Women Only, 정원, 시간 겹침, 성인 확인, 호스트 인증)은 DB 함수 안에서 한 트랜잭션으로 처리된다.
4. **UI 제어는 보조 수단이다.** 버튼 비활성화는 UX일 뿐이며, 최종 판단은 항상 서버(RPC)가 한다.
5. **기본 거부(RLS).** 새 테이블은 RLS를 켜고, 정책이 없으면 클라이언트 접근이 차단된 것으로 간주한다.

## 2. 기술 스택

| 영역 | 선택 |
|---|---|
| 프레임워크 | Next.js (App Router), **신규 시작 시점의 보안 지원 최신 안정 메이저 버전**, TypeScript `strict` |
| UI | Tailwind CSS + shadcn/ui, 모바일 우선 (`max-w-md` 중앙 정렬), PWA |
| 백엔드 | Supabase: Auth(Google, Apple, 이메일 OTP), PostgreSQL, RLS, RPC, Realtime, pg_cron |
| 다국어 | next-intl (기본 `en`, 지원 `ko` `ja` `zh`) |
| 검증 | Zod (폼·`details` JSONB·RPC 응답) |
| 호스팅 | Vercel + Supabase |
| 테스트 | Vitest(단위·통합, 컴포넌트는 jsdom + Testing Library), Playwright(E2E·axe 접근성 검사), pgTAP(DB) |
| 패키지 매니저 | pnpm — *기본 제안, 확정 전* |

## 3. 명령어

`package.json`에 없는 스크립트는 만들어서 사용한다.

```bash
pnpm dev                 # 개발 서버
pnpm build               # 프로덕션 빌드
pnpm lint                # ESLint
pnpm typecheck           # tsc --noEmit
pnpm test                # Vitest
pnpm test:e2e            # Playwright
supabase start           # 로컬 Supabase
supabase db reset        # 마이그레이션 + seed 재적용
pnpm gen:types           # supabase gen types typescript → types/database.ts
```

## 4. 폴더 구조 (제안)

```
src/
  app/[locale]/           # 라우트 (/, /slots/[id], /slots/new, /my, /me/trust, /notifications, /admin). 주소에는 로케일이 붙지 않는다
  components/             # UI 컴포넌트 (SlotCard, TrustBadge, BottomSheet ...)
  lib/
    supabase/             # client.ts(브라우저) server.ts(서버) admin.ts(service role) proxy-session.ts(proxy 세션 갱신). 서버 파일은 server-only
    rpc/                  # RPC 타입 래퍼 (join_slot, create_slot ...) + 에러 코드 매핑
    qr/                   # 체크인 QR 서명 생성·검증 (server-only)
    i18n/                 # next-intl 설정
  types/database.ts       # 자동 생성 파일 — 직접 수정 금지
messages/                 # en.json ko.json ja.json zh.json
supabase/
  migrations/             # 적용된 마이그레이션은 수정 금지, 새 파일 추가
  seed.sql
docs/                     # 설계 문서 (아래 참조)
```

## 5. 참조 문서

작업 시작 전에 해당 문서를 먼저 읽는다. 문서가 없거나 서로 충돌하면 **구현 전에 질문**한다.

- `docs/00-overview.md` 서비스 개요, MVP 범위
- `docs/01-domain-rules.md` 상태 전이도, 비즈니스 규칙(BR-01~18), 불변식, 알려진 한계
- `docs/02-rpc-contract.md` RPC 입력·검사 순서·반환·에러 코드, 읽기 API
- `docs/03-permissions.md` 권한 매트릭스, 필드 가시성, 권한 회귀 테스트
- `docs/04-screens.md` 화면 명세, UX 플로우, 에러 코드별 사용자 문구
- `docs/05-design-tokens.md` 디자인 토큰, 컴포넌트 규칙, 접근성
- `docs/06-backlog.md` 작업 단위와 인수 조건
- `JoinTable_개발문서_v2.1.docx`, `supabase/migrations/*` 원본 설계

## 6. 데이터 모델 핵심

- `users` 프로필 · `slots` 모임 · `participants` 참가(시간 겹침은 DB 제약으로 차단) · `venues` 장소 · `hotels` 숙소(로비 QR)
- `activity_categories` 활동 종류 · `areas` 지역 · `venue_walk_times` 숙소→장소 도보 시간(사전 계산)
- `social_links` SNS 계정 · `identity_verifications` 본인 인증 결과 · `benefit_redemptions` 혜택 · `reports` `blocks` `reviews` `notifications` · `venue_requests` 비제휴 장소 요청
- 비밀 테이블(`venue_secrets`, `slot_checkin_codes`)은 **클라이언트 접근 전면 차단**. service role 서버 코드로만 접근한다.
- 타인 정보를 읽을 때는 `users`를 직접 조회하지 말고 **`slot_roster` 뷰**를 쓴다(first name, 국적, 연령대, 성별, 방문 횟수, 인증 배지, SNS 공개 여부만 노출).
- 상태값
  - `slots.status`: `open`(최소 인원 미달) → `confirmed`(최소 인원 이상) → `full`(정원) / `completed` / `cancelled`
  - `participants.status`: `joined` `checked_in` `cancelled` `no_show`
  - 정원 계산은 `joined` + `checked_in` 합산. `slots.joined_count`는 서버가 갱신하며 클라이언트가 쓰지 않는다.

## 7. RPC 목록과 규칙

모든 RPC는 `{ ok: boolean, code?: string, ... }` 형태를 반환한다. `ok=false`의 `code`를 사용자 메시지로 매핑한다(i18n 키: `errors.rpc.<CODE>`). **DB 에러를 그대로 노출하지 않는다.**

| RPC | 호출 주체 | 비고 |
|---|---|---|
| `complete_onboarding(nationality, age_group, gender, languages, adult_confirmed, accept_terms, accept_privacy)` | 사용자 | 최초 1회, 성별은 이후 직접 수정 불가 |
| `create_slot(category, venue_id, title, description, start, duration_min, min, max, women_only, similar_age, main_language, meeting_point_text, details, share_social)` | 사용자 | 호스트 인증·성인 확인·카테고리 규칙 검증 |
| `join_slot(slot_id, swap, share_social)` | 사용자 | 시간 겹치면 `TIME_CONFLICT` → 확인 후 `swap=true` 재호출 |
| `leave_slot(slot_id)` | 사용자 | 호스트 이탈 시 승계 또는 슬롯 취소 |
| `request_venue_slot(category, place_name, place_address, place_link, desired_start, party_size, note)` / `cancel_venue_request(request_id)` | 사용자 | 비제휴 장소 요청. **운영자 승인 후에만** 그 장소로 개설할 수 있다 |
| `issue_checkin_code(slot_id)` / `check_in_with_code(slot_id, code)` | 호스트 / 참가자 | `host_code` 방식 |
| `upsert_social_link` / `remove_social_link` / `set_social_sharing` / `get_slot_social_links` | 사용자 | SNS 연결·모임별 공개·열람 |
| `perform_check_in(user_id, slot_id)` | **서버(service role)만** | QR 서명 검증 후 Route Handler에서 호출. 슬롯의 `checkin_method`가 `venue_qr`인지도 서버가 확인 |
| `resolve_venue_request(...)` / `set_venue_request_contacting(...)` | **서버(service role)만** | 운영자 처리. 운영자 권한은 앱 서버가 먼저 검증한다 |
| `redeem_benefit(redemption_id)` | **서버(service role)만** | 직원 PIN 검증 후 호출 |
| `mark_social_verified(user_id, platform, method)` | **서버(service role)만** | 계정 ID를 확인하지 않아 앱은 쓰지 않는다 |
| `start_identity_verification(user_id, provider, session_id)` / `record_identity_decision(provider, session_id, status)` | **서버(service role)만** | 본인 인증(Veriff, D-5). 세션 기록 / 서명을 확인한 결정 웹훅의 세션 id·상태만 기록 |
| `verify_social_oauth(user_id, platform, handle)` | **서버(service role)만** | SNS OAuth 콜백(X만, D-6). 저장된 계정 ID와 같을 때만 인증 |

주요 에러 코드: `AUTH_REQUIRED` `PROFILE_INCOMPLETE` `ADULT_REQUIRED` `WOMEN_ONLY` `WOMEN_ONLY_HOST_REQUIRED` `NOT_AVAILABLE`(차단 등, 사유 비노출) `SLOT_FULL` `SLOT_CLOSED` `TIME_CONFLICT`(`conflict_slot_id` 포함) `MULTIPLE_CONFLICTS` `HOST_CANNOT_SWAP` `ALREADY_JOINED` `HOST_VERIFICATION_REQUIRED` `VENUE_NOT_PARTNER` `VENUE_BUSY` `START_TOO_SOON` `END_TOO_LATE` `OUT_OF_WINDOW` `INVALID_CODE` `CONSENT_REQUIRED` `START_TOO_FAR` `VENUE_APPROVAL_REQUIRED` `APPROVAL_OUT_OF_RANGE` `CHECKIN_METHOD_MISMATCH` 등. 전체 목록은 `docs/02-rpc-contract.md`.

## 8. 비즈니스 규칙 요약

- **성사:** `min` 이상이면 confirmed, `max`에 도달하면 full. `confirm_deadline`(제휴 시작 1시간 전, 비제휴 3시간 전)까지 `min` 미달이면 자동 취소(크론).
- **Women Only:** `gender='female'`만 합류·개설. 성별은 온보딩 후 사용자가 직접 수정할 수 없다.
- **호스트 자격(D-21):** 개인 호스트는 SNS 주소만 입력해도 개설할 수 있다. SNS 인증(`verified_oauth`/`verified_manual`)이나 본인 인증을 마치면 "확인됨", 아니면 "계정 미확인" 배지를 표시한다. 점포 호스트(호텔, 게스트하우스, 음식점, 주점)는 홈페이지나 지도 주소를 입력하면 개설할 수 있고, 운영자가 제휴 등록한 점포는 "제휴 점포" 배지를 표시한다. 게스트의 인증은 선택이다.
- **SNS 공개:** 호스트의 SNS 또는 점포 주소는 호스트가 되는 조건이며 로그인 사용자에게 합류 전에도 공개한다. 게스트의 SNS는 기본 **비공개**, 모임별 동의로만 공개하고 게스트끼리는 서로 공개를 켠 경우에만 상호 열람한다. 열람은 반드시 `get_slot_social_links`를 통한다. 개인 SNS는 플랫폼과 계정 ID만 저장하고 링크는 앱에서 만든다. 점포 주소는 허용 도메인(구글 지도, 네이버 지도, 카카오맵, https 홈페이지)만 입력받아 저장한다.
- **체크인:** 확정된 슬롯의 참가자만, 시작 30분 전~종료 사이, 1회. `venue_qr`(다이닝: 서명 QR) / `host_code`(투어·공연: 호스트가 발급하는 6자리, 10분 유효, 시도 횟수 제한).
- **혜택:** 체크인 인원이 기준 이상이면 체크인한 전원에게 1인 1회 발급, 사용 처리는 서버가 기록.
- **취소·노쇼:** 시작 2시간 전 이후 취소(교체로 빠지는 것 포함)는 늦은 취소(매너 점수 차감). 종료 후 미체크인은 `no_show`(호스트가 체크인하지 않은 `host_code` 모임의 게스트는 제외). 호스트가 빠지면 체크인한 게스트도 승계 대상(D-9).
- **시간:** DB는 `TIMESTAMPTZ`, 표시는 `Asia/Seoul` 기준. 개설 후 시간 수정은 지원하지 않는다(취소 후 재개설).
- **연령:** MVP는 전 카테고리 만 19세 이상(`adult_confirmed_at`).
- **개설 가능 시간:** 최소 여유(기본 3시간)와 최대 여유를 `activity_categories.rules`에서 읽는다(제휴 다이닝 3시간 ~ 72시간이 시작값). 코드에 시간 값을 박지 않는다.
- **비제휴 장소:** `allow_non_partner_venue`인 카테고리(현재 `dining_meal`)에서만, 운영자가 승인한 `curated` 장소에 대해 **승인된 요청(1회용)** 또는 점포의 상시 허용이 있을 때만 개설한다. 개인 호스트는 장소 제한 없이 장소 이름과 주소를 직접 입력해 개설할 수 있다(D-21). 이 테이블은 `host_code`로 체크인하고 혜택이 없다.
- **체크인 방식은 슬롯 값(`slots.checkin_method`)으로 분기한다.** 카테고리 값으로 분기하지 않는다. `host_code` 슬롯은 체크인 인원이 `min`에 도달해야 방문 인증이 올라간다.

## 9. 보안 규칙

- `SUPABASE_SERVICE_ROLE_KEY`와 QR 서명 키는 **서버 전용**. `NEXT_PUBLIC_` 접두사 금지, 서버 모듈에는 `import 'server-only'`.
- service role 클라이언트는 `lib/supabase/admin.ts`에서만 생성한다. 사용자 요청 처리 중 불필요하게 쓰지 않는다.
- 클라이언트에서 `select('*')`로 `users`, `social_links` 등 타인 데이터를 읽지 않는다.
- 체크인 QR 페이로드는 `venue_id + HMAC 서명`. 서버에서 서명, 참가자 여부, 시간 창, 슬롯 확정 여부를 모두 검증한다.
- `check_in_with_code`, 로그인 시도 등 무차별 대입 가능 경로에는 서버 측 rate limit을 둔다.
- 이메일, 이름, SNS 계정, 국적 등 개인정보를 **로그에 남기지 않는다**.
- 본인 인증은 외부 사업자를 쓰고 신분증·여권 **원본 정보를 저장하지 않는다**(결과만 `identity_verifications`에).
- 비밀값은 `.env.local`에만 두고 커밋하지 않는다. 변경이 필요한 환경변수는 `.env.example`에 키만 추가한다.

## 10. 프런트엔드 규칙

- 모든 사용자 문구는 `messages/*.json`의 키로 관리한다. **하드코딩 금지.** 새 키는 `en`과 `ko`를 함께 추가한다.
- 다국어 라우팅: `localePrefix: "never"`(`src/lib/i18n/routing.ts`). `src/proxy.ts`가 쿠키(`NEXT_LOCALE`) → Accept-Language 순으로 언어를 정해 `/[locale]/...`로 rewrite한다. 새 page·layout은 `params.locale`로 `setRequestLocale`을 먼저 호출한다(정적 렌더 유지). 링크·이동은 `@/lib/i18n/navigation`을 쓴다. ja·zh에 없는 키는 en으로 대체된다.
- 상태별 화면(로딩, 빈 목록, 오류, 마감, 비로그인)을 반드시 구현한다.
- **디자인 토큰만 사용한다.** 색, radius, 그림자, 서체 값을 코드에 직접 쓰지 않고 `docs/05-design-tokens.md`의 CSS 변수를 Tailwind에 연결해 쓴다. shadcn/ui 기본 색 그대로 사용 금지.
- 모바일 우선: 터치 영역 44px 이상, 바텀시트 중심, 한 손 조작.
- 사용자에게는 내부 용어(`slot`)를 노출하지 않는다. 다이닝은 "table", 투어·공연은 "group"(`docs/04-screens.md` 0절).
- 문구를 가운뎃점(·)으로 이어 붙이지 않고, 대문자 라벨과 버튼 끝 화살표를 쓰지 않는다.
- 국기 이모지가 렌더링되지 않는 환경을 대비해 국가 코드를 함께 표기한다.
- 자리 상태는 **TableMeter 컴포넌트**(접시 원)로 표현하고 문구는 두 줄로 나눈다. 확정 전 "K자리 중 N자리가 찼어요" / "M명이 더 오면 확정돼요", 확정 후 "확정됨, N자리 남았어요".
- 좌석 수와 상태는 `slots` Realtime 구독으로 갱신한다. `participants`는 구독하지 않는다(RLS로 타인 행이 안 보임).
- 서버 컴포넌트를 기본으로 하고, 상호작용이 필요한 곳만 클라이언트 컴포넌트로 만든다.
- 인앱 브라우저(WeChat, LINE, Instagram, KakaoTalk)를 감지하면 외부 브라우저로 열기 안내를 보여준다.
- 카테고리별 확장 입력(`slots.details`)은 Zod 스키마로 검증하고, 스키마는 카테고리 코드를 키로 한 맵으로 관리한다.

## 11. 코딩 규칙

- 코드, 변수, 커밋 메시지는 영어. 주석과 문서는 한국어 가능. 커밋은 Conventional Commits(`feat:`, `fix:`, `docs:` ...).
- `any` 금지. `types/database.ts`(자동 생성)의 타입을 사용하고 RPC 호출은 `lib/rpc/`의 타입 래퍼를 거친다.
- **적용된 마이그레이션 파일은 수정하지 않는다.** 스키마 변경은 새 마이그레이션 파일로 추가한다.
- 새 RPC나 정책을 추가하면 `docs/02-rpc-contract.md`, `docs/03-permissions.md`를 함께 갱신한다.
- 불필요한 라이브러리를 추가하지 않는다. 추가가 필요하면 이유를 설명하고 확인받는다.

## 12. 작업 방식

1. **한 번에 한 작업(백로그 항목 하나)만** 한다. 범위를 넓히지 않는다.
2. 구현 전에 관련 `docs/`를 읽고, 이해한 내용과 변경할 파일 목록을 짧게 요약한다.
3. 규칙이 모호하거나 문서끼리 충돌하면 **추측하지 말고 질문**한다.
4. 작업 완료 전 아래 **완료 기준(DoD)** 을 모두 확인한다.
   - [ ] 해당 인수 조건 충족 (백로그의 Given/When/Then)
   - [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` 통과
   - [ ] 클라이언트 직접 쓰기, 하드코딩 문구, 카테고리별 분기가 없다
   - [ ] 에러 코드가 모두 i18n 메시지로 매핑되어 있다
   - [ ] 새 환경변수가 있으면 `.env.example`에 반영했다
   - [ ] 변경한 파일과 확인 방법을 요약해 보고했다
5. 스키마나 RPC를 바꿨다면 `supabase db reset`으로 처음부터 적용되는지 확인한다.

## 13. MVP 범위 밖 (요청 없이 구현하지 않는다)

결제, 모임 내 채팅, 웹푸시, 사용자 입력 텍스트 자동 번역, 티켓 판매·대리구매, 개설 후 시간 수정, 투어·공연 전용 화면(카테고리 `enabled`가 `false`인 동안).
Phase 1은 `dining_meal`, `dining_drink`만 활성화한다. 나머지 카테고리는 데이터만 존재하며 UI에서는 `enabled` 플래그로 자동 노출/숨김된다.
비제휴 장소는 운영자 승인 흐름(`dining_meal`만)과 개인 호스트의 직접 장소 입력(D-21)을 지원한다.

## 14. 미결정 사항 (임의로 정하지 말고 질문)

- 다이닝 정원 최종값(기본 min 4 / max 6, 초기에 min 3 실험 가능)
- 비로그인 사용자에게 노출할 프로필 범위
- nonbinary/undisclosed 사용자의 Women Only 이용 정책
- 지도 공급자와 도보 시간 방식(사전 계산 테이블 사용, 지도 표시 공급자 미정)
- 알림 채널(MVP는 인앱 + 이메일 가정)
- 노쇼·늦은 취소 패널티 수치(현재 SQL의 수치는 예시값)
- 법무 확인 전인 항목: 주류 혜택 표현, 호스트 역할(가이드·여행업 해당 여부), 개인정보 제3자 제공 문구
- 운영자의 장소 요청 처리 방식(담당 인력, 점포 연락 채널, 처리 목표 시간), 운영자 권한 방식(`docs/03-permissions.md` 5절)
- 개설 가능 시간 값(시작값이며 파일럿에서 개설 여유 시간대별 성사율을 보고 조정)
