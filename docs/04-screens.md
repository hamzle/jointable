# 04. 화면 명세 · UX 플로우

> 구현 전에 `05-design-tokens.md`(토큰·컴포넌트)와 `02-rpc-contract.md`(RPC 계약)를 함께 읽는다.
> 와이어프레임은 레이아웃 의도를 보여주는 스케치이며, 색·형태는 `05-design-tokens.md`를 따른다.

## 0. 용어 (사용자에게 보이는 말)

내부 이름(`slot`)을 화면에 노출하지 않는다. 사용자에게는 **활동 그룹별 명사**를 쓴다. 키는 `slot.noun.<group>`.

| 내부 | 사용자 문구 (en) | 비고 |
|---|---|---|
| slot (dining) | table | "Join this table", "Host a table" |
| slot (tour, show) | group | "Join this group", "Host a group" |
| host | host | |
| swap | swap | "Swap and join" |
| checked_in | checked in | |

한 동작은 흐름 전체에서 같은 이름을 쓴다. 버튼이 "Join this table"이면 성공 토스트는 "Joined this table"이다.

## 1. 정보 구조와 라우트

| 탭 | 라우트 | 로그인 | 설명 |
|---|---|---|---|
| Tables | `/` | 불필요 | 모임 피드 |
| (상세) | `/slots/[id]` | 불필요 | 모임 상세, 참여는 로그인 필요 |
| (개설) | `/slots/new` | 필요 | 단계형 시트 |
| My | `/my` | 필요 | 내 일정, 체크인, 혜택 |
| Alerts | `/notifications` | 필요 | 알림 |
| Me | `/me`, `/me/trust`, `/me/blocks` | 필요 | 프로필, 신뢰 인증, 차단 목록, 언어 |
| (약관) | `/terms`, `/privacy` | 불필요 | 이용약관, 개인정보 처리방침(S11) |

- 하단 탭 4개. 비로그인 사용자가 My, Alerts, Me를 누르면 로그인 시트를 연다(`intent`를 보존).
- **진입 경로:** 호텔 로비 QR `/?h=<hotel_code>` → 숙소와 지역을 컨텍스트로 저장하고 Tables로 이동.
- **의도 보존:** 로그인·온보딩 왕복 중 원래 하려던 동작(`join`, `create`, 슬롯 ID)을 쿠키로 보존하고, 완료 후 서버에서 **재검증하여 실행**한다. 실패하면 사유를 안내한다.
- 개설은 피드의 "Host a table" 버튼에서 시작한다(탭이 아님).

## 2. 공통 규칙

**모든 화면은 다섯 상태를 가진다:** 로딩(스켈레톤), 정상, 빈 상태, 오류(재시도), 비로그인 대체 화면. 구현 전에 각 상태 문구를 `messages/*.json`에 정의한다.

| 항목 | 규칙 |
|---|---|
| 시간 표시 | `Asia/Seoul` 기준. 첫 노출 시 "Seoul time" 보조 문구를 한 번 보여준다. 날짜는 "Today", "Tomorrow", 그 외 "Sat, Dec 20" |
| 문장 톤 | 일상어, sentence case, 능동태. 오류 문구는 사과하지 않고 **무슨 일인지와 다음 행동**을 말한다 |
| 구분 기호 | 문구를 가운뎃점(·)으로 잇지 않는다. 줄을 나누거나 별도 요소로 분리한다 |
| 오프라인 | 상단에 "You're offline" 배너, 쓰기 동작 버튼 비활성 |
| 인앱 브라우저 | WeChat, LINE, Instagram, KakaoTalk 감지 시 상단 배너로 외부 브라우저 열기 안내 |
| RPC 오류 | 코드를 4절 표의 문구로 매핑한다. 목록에 없으면 기본 오류 문구를 쓴다 |
| 중복 방지 | 쓰기 버튼은 처리 중 비활성. 낙관적 UI 금지(참여·개설·체크인) |

## 3. 화면별 명세

### S0. 진입 (`/?h=<hotel_code>`)

- 서버가 `hotels.qr_code`로 숙소를 조회해 지역과 숙소 컨텍스트를 설정한다. 비로그인은 쿠키, 로그인 사용자는 `users.current_hotel_id`.
- 유효하지 않은 코드면 컨텍스트 없이 피드를 열고 지역 선택을 보여준다.
- 첫 방문에는 한 줄 소개 시트를 한 번만 보여준다: "Join a table with locals and fellow travelers. Pick a time, show up, eat together." 버튼 "Browse tables".

### S1. 로그인과 온보딩 (바텀시트)

```
┌──────────────────────────────────┐
│ ━━                               │
│ Sign in to join                  │
│ [ Continue with Google ]         │
│ [ Continue with Apple  ]         │
│ [ Continue with email  ]  ← 이메일 OTP (구글 접근이 어려운 지역 대안)
└──────────────────────────────────┘
```

온보딩 (`is_onboarded=false`일 때, 1단계 필수 + 2단계 선택):

```
┌──────────────────────────────────┐
│ Tell us a little about you       │
│ Name           [               ] │
│ Country        [ Search…      ▾ ]│
│ Age group      (20s)(30s)(40s)(50s+)
│ Gender         ( ) Female ( ) Male│
│                ( ) Non-binary     │
│                ( ) Prefer not to say
│ Languages you speak  (EN)(KO)(JA)(ZH)…
│ [ ] I'm 19 or older              │
│ [ ] I accept the Terms           │
│ [ ] I accept the Privacy Policy  │
│ Women-only tables are open to people
│ who choose Female. You can't change
│ this later without contacting support.
│ [ Continue ]                     │
└──────────────────────────────────┘
```

- 필수 체크 3개가 모두 켜져야 `Continue`가 활성화된다. 호출: `complete_onboarding`.
- 약관·처리방침 체크 아래에 "Read the Terms" / "Read the Privacy Policy"(보조 버튼). 누르면 시트 안에서 본문이 펼쳐진다(스크롤 영역, `aria-expanded`). 시트를 떠나지 않아 입력이 남는다(S11).
- 사용 언어 칩은 8개: EN KO JA ZH ES FR DE VI(대문자 코드로 저장), **1개 이상 필수**(JT-103에서 결정). 목록은 `src/lib/onboarding/schema.ts`의 `LANGUAGES`.
- 국가는 ISO 3166-1 alpha-2 249개, 이름은 화면 로케일(`Intl.DisplayNames`), 각 항목은 국기 + 코드 + 이름. 이름이나 코드로 검색한다.
- 1단계를 이번에 마치면 2단계(SNS)로 가고, 2단계에서 계정을 추가하든 건너뛰든 보존한 의도를 이어서 실행한다. `ALREADY_ONBOARDED`면 2단계 없이 바로 실행한다(JT-104).
- 2단계 계정 ID는 앞의 `@`와 공백을 떼고 `^[A-Za-z0-9._-]{1,64}$`로 먼저 검사한다. `INVALID_HANDLE`·`UNSUPPORTED_PLATFORM`은 해당 입력 옆에, 동의가 꺼져 있으면 `Add account`가 비활성이고 `CONSENT_REQUIRED` 문구가 버튼 위에 보인다.
- 2단계(선택) "Add a social account": 플랫폼 칩(Instagram, Facebook, X, Threads, TikTok, LINE, KakaoTalk, WeChat) + 계정 ID 입력 + 동의 체크. 호출: `upsert_social_link`. 버튼 "Add account"와 "Skip for now". 건너뛰어도 게스트로 참여할 수 있음을 알린다.
- 이름은 필수 입력이다(앞뒤 공백 제거 후 1~30자, 규칙·오류 문구는 S10 표시 이름과 같다). Google·Apple 계정에 이름이 있으면 미리 채우고 고칠 수 있다. 이메일 코드로 가입하면 빈 칸이다. 다른 사람에게는 first name만 보인다고 입력 아래에 안내한다.
- 구현 메모(JT-102)
  - 이메일 OTP는 6자리 코드 메일(`supabase/templates/otp.html`)을 쓴다. 운영 프로젝트도 대시보드의 Magic Link·Confirm signup 템플릿을 같은 내용으로 맞춘다.
  - 코드 확인(`verifyOtp`)은 브라우저에서 부른다. 시도 제한은 Supabase Auth의 IP당 rate limit이고, 429는 `RATE_LIMITED` 문구로 보인다. 서버에서 부르면 모든 사용자가 서버 IP 하나로 묶이므로 서버로 옮기지 않는다.
  - OAuth 복귀: `/api/auth/callback`(코드 교환) → `/auth/continue`(의도 실행). 제공자 콘솔 설정과 Redirect URL 등록은 운영 작업이다.
  - 의도 실행은 서버 Action `resumeIntentAction`. 온보딩 전이면 의도를 남기고 온보딩 단계로, 온보딩을 마치면 다시 부른다(JT-103). 실행 직전에 의도를 지워 한 번만 실행하고 실패해도 자동 재시도하지 않는다.
  - (JT-208) 참여 의도는 서버가 `join_slot`을 직접 부르지 않고, 의도를 지운 뒤 클라이언트 참여 흐름(S2 "참여 흐름")에 넘긴다. 첫 참여 안내·성공 토스트·오류 문구·교체 대화상자가 버튼으로 참여할 때와 같다.

### S2. 피드 (`/`)

```
┌──────────────────────────────────┐
│ Near Hotel Mono, Hongdae   [EN ▾]│  숙소 컨텍스트 + 언어
├──────────────────────────────────┤
│ (Today)(Tomorrow)(This week)     │  날짜 칩
│ (All)(Korean meal)(BBQ and drinks)│ 카테고리 칩
│ [ ] Women-only tables            │
├──────────────────────────────────┤
│ 18:30                 ( Needs 1 more )
│ Today
│ Samgyeopsal night in Yeonnam     │
│ Jeon's Grill, 7 min walk from your hotel
│ (A)(M)(J)( )( )( )               │  ← Table Meter
│ 3 of 6 seats taken               │
│ 1 more person confirms this table│
│ US  Anna  30s  F  [verified]     │  호스트
│ (Women only) (Free side dish) (English)
│ [      Join this table       ]   │  Secondary
├──────────────────────────────────┤
│ 20:00                  ( Confirmed )
│ ... 다음 카드 ...                │
└──────────────────────────────────┘
          [ Host a table ]
  Tables     My     Alerts     Me
```

- **정렬:** 시작 시각 빠른 순. 같은 시각이면 성사에 가까운 것(채워진 비율이 높은 것) 먼저. 마감(full)은 뒤쪽으로.
- **그룹 탭**(Dine / Explore / Show)은 `activity_categories.enabled`인 그룹이 2개 이상일 때만 노출한다. Phase 1에서는 숨김.
- **카드 행동 버튼 규칙**

| 조건 | 버튼 | 동작 |
|---|---|---|
| 참여 가능 | "Join this table" | `join_slot` |
| 내 일정과 시간 겹침(로그인 상태에서 사전 감지) | "Swap and join" | S3 교체 확인 대화상자 |
| 마감 | "Table is full" (비활성) | |
| Women only이고 내 성별이 female이 아님 | "Women-only table" (비활성) + 사유 한 줄 | |
| 이미 참여 중 | "You're in" (비활성) | |
| 비로그인 | "Join this table" | 로그인 시트(의도 보존) |

- **장소 배지:** 제휴 장소는 "JoinTable partner", 운영자가 점포에 확인한 비제휴 장소는 "Checked with the venue", 점포 호스트의 자기 점포는 "Host's store"(JT-312, Store 아이콘, 혜택 없음), 고궁·둘레길 같은 공공 장소는 배지 없음. 비제휴 장소는 혜택이 없다는 점을 상세 화면에서 설명한다. 필터에 "Partner places only"를 둔다.
- **빈 상태:** "No tables here yet." / "Be the first to host one for tonight." / 버튼 "Host a table".
- **오류:** "We couldn't load tables." / 버튼 "Try again".
- **실시간:** `slots`의 `joined_count`, `status` 구독. 변경 시 Table Meter의 새 접시 전환과 문구를 갱신하고 `aria-live`로 알린다. 카드 순서는 사용자가 스크롤 중일 때 즉시 재정렬하지 않는다(상단 "New updates" 칩으로 알림).
- **첫 참여 안전 안내(한 번만, 참여 직전):** 시트 "Before your first table" — 세 줄: "Meet at the public venue shown here." / "Tell a friend where you're going." / "You can cancel free until {deadline}." 버튼 "Got it, join this table" / "Not now".
- 구현 메모(JT-204)
  - 필터는 주소 매개변수로 둔다(공유·뒤로 가기에서 복원). 날짜 칩은 Asia/Seoul 날짜 기준 Today(지금~자정), Tomorrow, This week(오늘 포함 7일). 다시 누르면 해제.
  - 카테고리 칩은 `activity_categories`(enabled, 현재 그룹) 행의 이름으로 만든다. 1개뿐이면 숨긴다. "Women-only tables"와 "Partner places only"는 토글 칩이다.
  - 지역 스위치(`?area=`)는 숙소 컨텍스트일 때 칩 줄로 보인다(기본값 = 숙소 지역, "All areas" = `all`). 컨텍스트가 없으면 머리의 지역 선택(쿠키)이 같은 역할을 하고, 고르면 남은 `?area=`를 지운다.
  - 그룹 탭 이름은 `feed.groups.<group_code>`(Dine / Explore / Show). 그룹을 바꾸면 카테고리 선택을 비운다.
  - "Host a table"은 목록 아래에 떠 있고(탭바 위), 빈 상태에서는 빈 상태의 버튼이 대신한다. 비로그인이면 로그인 시트(개설 의도 보존) 후 `/slots/new`.
  - 비로그인도 `slot_roster` 범위(first name, 국적, 연령대, 성별, 방문 횟수, 인증 배지)를 본다(D-2: 이 기본안 유지로 결정).
- 구현 메모(JT-205)
  - 목록에 보이는 모임만 `slots` UPDATE로 구독한다(`id=in.(...)`, 최대 100개). 새로 열린 모임(INSERT)은 다음 조회 때 보인다.
  - "스크롤 중"은 화면이 맨 위(8px 이내)를 벗어났거나 마지막 스크롤 후 1초 이내인 경우다. 이때 순서를 바꿔야 하는 변화는 값만 바꾸고 "New updates" 칩을 띄운다. 칩을 누르면 재정렬하고 목록 맨 위로 이동한다.
  - 변화는 `aria-live="polite"`로 "{제목}: {미터 문장}"을 알린다.
  - 구독이 끊겼다 다시 붙거나(`SUBSCRIBED` 재수신) 브라우저가 다시 온라인이 되면 서버 컴포넌트를 다시 조회한다.
  - 참가자 이니셜은 실시간으로 늘지 않는다(`participants`를 구독하지 않으므로). 새 접시는 이니셜 없이 채워지고 다음 조회 때 맞춰진다.
  - 취소·완료로 바뀐 모임은 RLS상 참가자에게만 변경이 전달된다. 그 밖의 사용자는 다음 조회 때 목록에서 빠진다.
- 구현 메모(JT-206)
  - 버튼 판단은 `src/lib/slot/card-action.ts`의 `cardAction()`. 우선순위: 이미 참여 → 마감 → Women only 비대상 → 내 일정과 겹침 → 비로그인 → 참여 가능.
  - 로그인 사용자는 본인 `users.gender`와 본인 `participants`(joined/checked_in, 종료 전) + 슬롯 시간으로 미리 판단한다. 겹침은 `[start, end)` 기준(DB `tstzrange &&`와 같다).
  - 성별을 아직 입력하지 않았으면(온보딩 전) Women only로 막지 않고 서버(`PROFILE_INCOMPLETE`)에 맡긴다. nonbinary·undisclosed는 서버 규칙대로 비대상이다(정책 미결정, CLAUDE.md 14절).
  - 비활성 버튼은 `aria-disabled`로 포커스를 유지하고, 사유 한 줄을 `aria-describedby`로 연결한다. 호스트면 "You're hosting this table."
  - "Join this table"은 Server Action(`joinSlotAction`, `p_swap=false`)으로 부른다. 성공하면 피드를 다시 조회하고, `TIME_CONFLICT`면 교체 대화상자를 연다. 교체 실행은 JT-209(S3 교체 대화상자), 첫 참여 안내·성공 토스트는 JT-208.
- 구현 메모(JT-208, 참여 흐름)
  - 카드·상세 버튼과 로그인 후 재개가 모두 `JoinFlowProvider`(`src/components/slot/join-flow.tsx`)를 거친다. 서버 쪽은 `runJoinFlow`(`src/lib/slot/join.ts`).
  - 첫 참여 판단: 본인 `participants` 행이 하나도 없으면(역할·상태 무관) 서버가 RPC 전에 안내가 필요하다고 돌려준다. 조회가 실패하면 안내를 보여 준다. "Got it"을 누르면 이 기기에 `localStorage.jt_first_join_seen`을 남겨 참여가 실패해도 다시 띄우지 않는다. 새 기기에서는 참여 기록이 생기기 전까지 다시 보인다.
  - `{deadline}`은 슬롯의 `cancel_deadline`(Asia/Seoul, "Today 16:30" 형식).
  - 낙관적 UI 없음: 응답 전에는 버튼만 처리 중(`aria-busy`)이고, 미터·버튼은 성공 후 다시 조회하거나 Realtime으로 바뀐다. 성공 토스트 "Joined this table"(그룹은 "group").
  - `PROFILE_INCOMPLETE`는 문구를 보이고 참여 의도를 남긴 채 온보딩 시트를 연다. `TERMS_UPDATED`는 의도를 남긴 채 약관 동의 시트(S11)를 열고, 동의하면 참여를 이어서 한다. `AUTH_REQUIRED`는 로그인 시트. 그 밖의 코드는 4절 문구 토스트(`NOT_AVAILABLE`은 사유를 드러내지 않는다).

### S3. 모임 상세 (`/slots/[id]`)

```
┌──────────────────────────────────┐
│ ‹ Back                      ⋯    │  ⋯ = Report, Share(후속)
│ 18:30 to 20:00                   │
│ Today
│ Samgyeopsal night in Yeonnam     │
│ ( Needs 1 more )  (Women only)   │
│ (A)(M)(J)( )( )( )  큰 미터       │
│ 3 of 6 seats taken               │
│ 1 more person confirms this table│
│ ─────────────────────────────    │
│ Place                            │
│ Jeon's Grill  [Official page]    │
│ 7 min walk from your hotel [Map] │
│ Language   English               │
│ Cost       Pay for your own meal. JoinTable doesn't handle payments.
│ Free cancel until 16:30          │
│ ─────────────────────────────    │
│ Who's at this table              │
│ Host                             │
│ US Anna 30s F [Account verified] [View accounts]
│ Guests                           │
│ KR Min 20s M  4 verified visits  │
│ ...                              │
│ ─────────────────────────────    │
│ [ ] Share my social accounts with this table
│     Only people who also share can see yours. Turn off anytime.
│ [        Join this table       ] │  Primary, 하단 고정
└──────────────────────────────────┘
```

- **참가자 목록**은 `slot_roster` 뷰만 사용한다(first name, 국적, 연령대, 성별, 방문 횟수, 인증 배지).
- **SNS 영역** ("View accounts"): `get_slot_social_links` 결과만 표시한다.
  - 호스트가 공개를 켰다면 로그인 사용자는 합류 전에도 호스트 계정을 볼 수 있다.
  - 게스트끼리는 서로 이 모임에서 공개를 켠 경우에만 볼 수 있다(상호 공개).
  - 링크는 새 창, 열기 전 "You're leaving JoinTable" 안내. 링크 URL은 앱에서 플랫폼별로 생성한다.
  - SNS를 연결하지 않았으면 공개 토글은 비활성이고 "Add an account in Me" 링크를 보여준다.
- 구현 메모(JT-211, SNS 영역과 공개 토글)
  - 조회는 `src/lib/slot/social.ts`: 로그인 사용자만 `get_slot_social_links`를 부르고(비로그인은 호출 없이 배지만), 결과를 참가자별로 묶는다. 내 계정 유무는 본인 `social_links` 행 수로 판단한다.
  - 계정이 열람 가능한 참가자 행에만 "View accounts"가 붙고, 시트에 플랫폼·계정 ID·인증 배지가 보인다. 링크는 `src/lib/social/url.ts`가 만든다(Instagram, Facebook, X, Threads, TikTok). LINE·KakaoTalk·WeChat은 공개 프로필 URL이 없어 "Copy ID"로 대체한다(06 I-9).
  - "Open"을 누르면 같은 시트 안에서 "You're leaving JoinTable" 안내로 바뀌고, "Continue to {platform}"이 새 탭(`noopener noreferrer`)으로 연다.
  - 점포 호스트(JT-312): 호스트 행의 시트 맨 위에 점포 이름과 주소 종류("Google Maps"/"Naver Map"/"KakaoMap"/"Website") 줄(`host-store`)이 있고, SNS와 같은 "You're leaving JoinTable" 안내를 거쳐 연다. 조회는 `get_slot_host_store`(로그인 사용자만, BR-16 규칙). SNS가 없어도 점포가 있으면 "View accounts"가 붙는다.
  - 공개 토글은 참가자 목록 아래에 있다. 호스트에게는 토글 대신 "You're the host, so people who are signed in can see your social account."를 보인다(D-21, JT-311. Me의 내 일정 카드도 같다). 비로그인이면 없고, 참여 전에는 참여할 수 있을 때만 보인다. 참여 전 값은 "Join this table"이 `join_slot(p_share_social)`로 넘긴다(첫 참여 안내·교체 대화상자를 거쳐도 유지, 로그인 후 재개된 참여는 비공개). 참여 후에는 `set_social_sharing`을 부르고 응답 뒤에 값이 바뀐 다음 다시 조회한다(낙관적 UI 없음).
  - 계정이 없으면 비활성 + "Add an account in Me"(`/me`)이며 서버를 부르지 않는다(G6). 시작 후에는 켤 수 없고("Sharing can't be turned on after the table starts.") 끄기만 된다.
- **교체(스왑) 대화상자:** `join_slot`이 `TIME_CONFLICT`를 반환하면 열린다.

```
┌──────────────────────────────────┐
│ Swap to this table?              │
│ You're already booked 18:30 to 20:00:
│ "Ramen night in Hongdae"         │
│ If you swap, you'll leave that   │
│ table and join this one.         │
│ (마감 뒤) The free cancellation  │
│ time for that table has passed,  │
│ so swapping lowers your manner score.
│ [ Swap and join ]  [ Keep my table ]
└──────────────────────────────────┘
```
  `Swap and join` → `join_slot(swap=true)`. `HOST_CANNOT_SWAP`이면 호스트라 교체할 수 없다는 안내(4절).
  - 구현 메모(JT-209)
    - 카드의 사전 감지("Swap and join")와 서버의 `TIME_CONFLICT`가 같은 대화상자(`SwapDialog`, 참여 흐름 `JoinFlowProvider`)를 연다. 겹치는 모임 제목·시간은 `conflict_slot_id`로 조회한다.
    - "Swap and join"은 같은 모임으로 `join_slot(p_swap=true)`를 다시 부른다. 교체할 일정이 있으면 첫 참여가 아니므로 첫 참여 안내를 거치지 않는다.
    - 응답 전에는 대화상자가 열린 채 버튼만 처리 중이다(낙관적 UI 없음). 성공하면 토스트 "Swapped to this table"(그룹은 "group") 후 다시 조회해 두 모임의 미터가 함께 바뀐다.
    - `MULTIPLE_CONFLICTS`·`HOST_CANNOT_SWAP`·`ALREADY_CHECKED_IN_ELSEWHERE`·`SLOT_FULL`은 대화상자를 닫고 4절 문구만 보인다. 기존 일정은 서버가 그대로 둔다(합류가 실패하면 취소도 롤백, pgTAP `swap.test.sql`).
    - 늦은 취소 경고(JT-212, D-9 G7): 대화상자를 여는 시각이 겹치는 일정의 `cancel_deadline` 뒤면 본문 아래에 "The free cancellation time for that table has passed, so swapping lowers your manner score."(ko "그 테이블은 자유롭게 나갈 수 있는 시각이 지나서, 교체하면 매너 점수가 내려가요.")를 덧붙인다. 마감 시각은 내 일정(`Booking.cancelDeadline`) 또는 `conflict_slot_id` 조회에서 읽고, 모르면 경고하지 않는다(최종 판단은 `join_slot`).
- **취소 버튼**(참여 중): "Leave this table" → 확인 시트. 마감 시각(`cancel_deadline`) 이후면 "Leaving now counts as a late cancellation and lowers your reliability score."를 추가한다. 호출: `leave_slot`.
- 호스트가 떠나면 다음 참가자에게 호스트가 넘어간다는 안내를 보여준다("Another guest will become host").
- 구현 메모(JT-210, 나가기)
  - 상세 하단 버튼: 본인 참가가 `joined`면 "Leave this table"(Destructive), `checked_in`이면 나갈 수 없으므로 "You're in"(비활성)을 그대로 둔다(서버도 `NOT_JOINED`). 피드 카드에는 나가기 버튼이 없다.
  - 확인 시트: "Your seat opens up for someone else." + 호스트면 다른 참가자가 있을 때 "Another guest will become host.", 혼자면 "No one else has joined yet, so this table will be cancelled." 시트를 여는 시각이 `cancel_deadline` 이후면 늦은 취소 경고를 덧붙인다. 버튼은 "Leave this table"(Destructive) / "Stay".
  - 응답 `{ late_cancel }`이면 토스트 "You left this table" 후 다시 조회한다. `{ slot_cancelled }`면 "You left, so this table was cancelled." 후 피드로 이동한다. 실패하면 4절 문구 후 다시 조회한다.
  - 시작 후 나가기(G8)는 D-9 결정대로 막지 않고 늦은 취소로 안내한다(체크인 전까지).
- **신고:** `⋯` 메뉴와 참가자 행에서 열린다(S8).
- 구현 메모(JT-207)
  - 조회는 `src/lib/slot/detail.ts`. 타인 정보는 `slot_roster`만 읽는다(정적 검사 `tests/slot-detail.test.ts`). 취소·완료 모임은 RLS상 호스트·참가자에게만 보이고, 그 밖에는 "We couldn't find this table." 빈 상태와 "Browse tables"가 보인다. 형식이 틀린 ID도 같다.
  - 상태·미터·하단 Primary 버튼은 `slots` 구독(`useSlotUpdates`, 피드와 공용)으로 갱신하고 미터 문장을 `aria-live`로 알린다. 취소·완료면 버튼 대신 "This table was cancelled." / "This table has ended."
  - 하단 버튼 규칙은 카드와 같다(`cardAction`). 참여 중이면 "You're in"(비활성, 사유 한 줄). 상세에서는 `joined`일 때 "Leave this table"로 바뀐다(JT-210).
  - 장소: 이름, 공식 페이지(http(s)만, 새 탭), 숙소 컨텍스트면 도보 시간, 아니면 지역과 주소. **지도 링크는 지도 공급자를 정할 때까지 생략한다**(D-7은 도보 시간 산출만 결정, JT-808).
  - 비용은 `cost_note`가 있으면 그 값, 없으면 결제 안내 문구. `ticket_policy='each_buys_own'`이면 "Everyone buys their own ticket."을 덧붙인다. 무료 취소는 `cancel_deadline` 기준(지났으면 "Free cancellation has ended.").
  - `venue_source='curated'`면 비제휴 안내와 "JoinTable benefits are only at partner places.", 제휴면 혜택 문구와 체크인 인원 조건.
  - `venue_source='user_added'`(JT-313)면 "호스트가 고른 장소, 제휴 장소 아님" 안내와 혜택 없음 문구. 주소는 로그인 사용자에게만 지역 뒤에 붙고 "Open in Google Maps" 링크(새 탭, 구글 지도 검색)가 보인다. 비로그인이면 "Sign in to see the address."
  - `⋯` 메뉴의 Report는 모임 신고 시트를 연다(JT-602, S8 구현 메모. 비로그인은 로그인 시트). SNS 영역·공개 토글은 위 JT-211 메모.

### S4. 모임 개설 (`/slots/new`, 풀스크린 시트, 5단계)

```
 Step 1 of 5   What are you hosting?
 (Korean meal)(BBQ and drinks)       ← enabled 카테고리만
 Step 2 of 5   Where?
 (Partner places)(Confirmed places)(Request a place)
 [venue list: name, venue badge, walk time from your hotel]
 Step 3 of 5   When?
 (date) (time in 30-minute steps)
 Earliest start: now + {min_lead_hours}   Latest start: now + {max_lead_hours}
 Step 4 of 5   Who can join?
 Seats to confirm  [ - 4 + ]   Max seats  [ - 6 + ]
 [ ] Women only (female hosts only)
 [ ] Prefer similar ages
 People who are signed in can see your social account before they join this table.
 Language [EN ▾]   Title [____]   Note [____]
 Step 5 of 5   Review
 Summary + "Free cancel until {start - 2h}".
 "If fewer than {min} people join by {hours} hour(s) before the start, this table is cancelled automatically."
 [ Host this table ]
```

- 단계는 순서가 있는 내용이므로 "Step N of 5" 표기를 쓴다(이 화면에서만).
- 카테고리별 추가 필드(`details`)는 Zod 스키마로 검증하고 4단계에 추가로 보여준다(Phase 2 이후: 집결지 핀, 난이도 등).
- **호스트 자격 게이트(D-21, JT-310):** `HOST_VERIFICATION_REQUIRED`가 반환되거나 SNS 주소(미인증 포함)도 본인 인증도 없으면 1단계 진입 전에 막는 화면을 보여준다. 제목 "Add a social account to host", 선택지 "Add a social account"/"Verify your ID", 버튼 "Add an account"(→ `/me/trust`, 개설 의도 보존). 호스트에는 "Account verified"/"ID verified", 제휴 장소에 연결된 점포 계정이면 "Partner store"(맨 앞, JT-312b, D-21j), 셋 다 없으면 "Account not verified" 배지를 보인다(카드, 상세 명단).

```
 Verify to host a table
 Hosts need to confirm who they are so guests feel safe.
 Choose one:
  [ Verify a social account ]   [ Verify your phone or ID ]
 Guests don't need to verify.
 [ Go to verification ]   (이동 경로: /me/trust)
```

- 구현 메모(JT-301, 호스트 인증 게이트)
  - `/slots/new` 진입 판단은 `src/lib/slot/host-access.ts`: 비로그인 → "Sign in to host a table"(로그인 시트, 개설 의도 보존), 온보딩 전 → "Finish profile"(온보딩 시트), 호스트 인증 없음 → 게이트, 그 밖 → 1단계. 조회 실패는 오류 문구 + "Try again".
  - 자격 기준은 `social_links` 행(미인증 포함, D-21), `identity_verifications` 본인 행, `store_hosts` 본인 행(JT-312) 중 하나다. 게이트 선택지에 "Add your store (hotel, guesthouse, restaurant or bar)"가 있다. DB의 `can_host`와 같다. 게이트 여부는 카테고리 값으로 정한다: 활성 카테고리 중 `host_trust_required=false`가 있으면 막지 않는다(현재는 모두 `true`라 미인증이면 항상 게이트).
  - `HOST_VERIFICATION_REQUIRED`는 `opensHostGate()`로 같은 게이트(`HostGate`)를 연다. 개설 RPC 연결(JT-305)에서 쓴다.
  - "Go to verification"은 개설 의도(`create`)를 보존하고 `/me/trust`로 간다. `/me/trust`는 JT-501 전까지 임시 화면이며, 개설 의도가 남아 있으면 "Back to hosting"을 보여 준다. 1단계가 열리면 의도를 지운다.
  - 1단계의 카테고리 선택은 아래 JT-302 메모.
- 구현 메모(JT-302, 1~2단계)
  - 값은 `src/lib/slot/create-options.ts`(사용자 세션, RLS 적용), 탭·목록 규칙은 `src/lib/slot/create-venues.ts`. 카테고리 값만 읽는다.
  - 1단계: `enabled` 카테고리(라디오 카드). 고르면 "Next"가 활성.
  - 2단계 탭: Partner places는 항상. Confirmed places는 비제휴 장소를 쓸 수 있는 카테고리(`requires_partner_venue=false` 또는 `allow_non_partner_venue=true`)에서만 보이며, 제휴가 필요한 카테고리면 상시 허용 장소와 내 미사용 승인 요청(승인 시간대가 끝나지 않은 것)의 장소만 보인다("Approved for your request"). Request a place는 `allow_non_partner_venue`에서만. 따라서 `dining_drink`는 Partner places만 보인다.
  - 목록은 `allowed_venue_types` 안의 장소만, 배지(VenueBadge)와 숙소 컨텍스트면 도보 시간(가까운 순), 아니면 지역.
  - Your store 탭(JT-312): 내 점포 장소(`source='store'`, 본인 것만 조회)의 유형이 카테고리의 `allowed_venue_types`에 있으면 맨 앞에 보인다. 남의 점포는 목록에 없다. 자기 점포는 비제휴 흐름이 아니라 시간 규칙은 제휴 값, 체크인은 호스트 코드.
  - 운영자가 내 점포를 제휴 장소에 연결하면(JT-312b, D-21i) 자기 장소는 닫혀 목록에서 빠지고, 연결된 제휴 장소가 Your store 탭에 보인다(Partner places 탭에도 그대로). 그 장소 모임은 QR 체크인과 혜택을 쓴다.
  - Request a place 탭은 안내와 `/slots/request` 링크만 둔다. 요청 폼은 JT-701 전까지 임시 화면이다.
  - Your own place 탭(JT-313, D-21d): 카테고리의 `allow_free_venue`가 켜져 있으면 마지막에 보인다. 목록이 아니라 장소 이름(80자)·지역(켜진 지역 선택)·주소(200자) 입력이고, 위에 "제휴 장소가 아니라 호스트 코드로 체크인하고 혜택이 없다"는 안내를 둔다. 탭을 고르면 그 장소를 고른 것이고, "Next"를 누르면 형식을 확인해 입력 옆에 문구를 붙이고 첫 오류 칸으로 포커스를 옮긴다(`src/lib/slot/free-place.ts`). 시간 규칙은 제휴 값(3단계), 5단계 요약에 장소 이름·지역과 주소, 호스트 코드 안내가 보인다. 개설은 `create_free_venue_slot`(02 2.2a)이며 `FREE_VENUE_NOT_ALLOWED`·`INVALID_INPUT`은 2단계로 돌아간다. 직접 입력 장소는 누구의 목록에도 나오지 않는다.
  - 단계가 바뀌면 제목으로 포커스를 옮긴다.
- 구현 메모(JT-303, 3단계 시간)
  - 범위 계산은 `src/lib/slot/create-time.ts`. `create_slot`의 시간 검사를 화면에서 미리 따라 하며 최종 판단은 RPC가 한다.
  - 최소 여유는 비제휴 흐름(제휴가 필요한 카테고리의 비제휴 장소)이면 `non_partner_rules.min_lead_hours`, 아니면 `rules.min_lead_hours`. 최대 여유는 `rules.max_lead_hours`. 종료 상한은 `rules.latest_end_local`(종료 = 시작 + `default_duration_min`, 서울 시각의 시:분 비교). 규칙 JSON은 Zod로 읽고, 값이 없거나 잘못되면 그 제한을 두지 않는다(코드에 기본 시간 값을 두지 않으며 서버가 기본값으로 다시 검사한다).
  - 승인 요청 장소(상시 허용이 없는 비제휴 장소)는 승인 시간대 안에서 시작하고 끝나는 시각만 고를 수 있고, 승인 시간대와 최대 인원을 안내한다. 상시 허용 장소는 시간대 제한이 없다.
  - 화면: "Seoul time" 보조 문구 1회, 날짜 칩(선택 가능한 시각이 있는 날만, Today/Tomorrow/"Sat, Dec 20"), 시간은 그날의 30분 단위 48개를 담은 선택 상자이며 범위 밖은 비활성. "Start between {earliest} and {latest}." 안내. 고를 시각이 없으면 다른 장소를 고르라는 문구.
  - 범위는 3단계에 들어올 때의 현재 시각으로 계산한다. 장소나 카테고리를 바꾸면 고른 시간을 지운다.
  - 최대 여유가 없는 카테고리는 날짜를 14일까지만 보여 준다(표시 범위이며 규칙이 아니다).
- 구현 메모(JT-304, 4단계 인원·옵션)
  - 입력 검사는 `src/lib/slot/create-form.ts`(Zod). 인원은 `2 ≤ min ≤ max ≤ 12`(slots CHECK와 같음), 장소 상한(승인 요청의 `approved_party_max` 또는 상시 허용의 `max_party_size`, 둘 다면 큰 값)도 막는다. 스테퍼는 각 범위 안에서만 움직이고 `min > max`는 "Next"를 누를 때 Zod가 막는다. 오류는 입력 아래 문구 + `aria-invalid`, 첫 오류 입력으로 포커스.
  - 기본값: 카테고리 `default_min`/`default_max`(장소 상한 안으로), 진행 언어는 내 사용 언어의 첫 번째(없으면 EN). 카테고리·장소를 바꾸면 기본값으로 돌아간다.
  - Women only는 내 성별이 `female`일 때만 켤 수 있고, 아니면 비활성 + 사유. SNS 공개는 SNS 계정이 하나라도 있어야 켤 수 있다(기본 꺼짐). Prefer similar ages는 누구나.
  - 제목은 필수(60자), 메모는 선택(500자). 길이 한도는 DB에 없어 화면에서 정한 값이다.
  - `details`는 카테고리 코드를 키로 한 스키마 맵(`src/lib/slot/create-details.ts`). Phase 1은 전부 빈 객체이고, 맵에 없는 카테고리는 다음으로 갈 수 없다. 모든 카테고리 코드에 스키마가 있는지 Vitest(마이그레이션)와 E2E(DB)로 검사한다.
- 구현 메모(JT-305, 5단계 확인과 생성)
  - 요약(활동, 장소, 시작(Seoul time), 인원, 진행 언어, 제목, 메모, 켠 옵션), "Free cancel until {start − 2h}"(개설 시 고정되는 `cancel_deadline`), 자동 취소 안내(`confirm_hours_before`, 비제휴 흐름은 `non_partner_rules` 값. 값이 없으면 시간 없이 안내).
  - "Host this table"은 Server Action(`createSlotAction`)이 형식을 Zod로 다시 검사한 뒤 `create_slot`을 한 번 부른다(`p_duration_min`은 NULL = 카테고리 기본값). 버튼은 처리 중 비활성이고 연속 탭이 같은 틱에 들어와도 한 번만 호출한다.
  - 성공: 토스트 "Table created" 후 상세로 이동(`replace`, 뒤로 가기로 개설 화면에 돌아오지 않음).
  - 오류는 `src/lib/slot/create.ts`가 고칠 단계로 돌려보내고 입력 옆에 문구를 보인다. 그 값을 바꾸면 문구가 사라진다.
    - 3단계(시간 선택 아래): `START_TOO_SOON`(+hours), `START_TOO_FAR`, `END_TOO_LATE`, `VENUE_BUSY`, `TIME_CONFLICT`("This overlaps with one of your plans. Pick another time."), 승인 시간대가 있는 `APPROVAL_OUT_OF_RANGE`
    - 4단계: 상시 허용 인원만 있는 `APPROVAL_OUT_OF_RANGE`(최대 인원), `WOMEN_ONLY_HOST_REQUIRED`(Women only)
    - 2단계: `VENUE_INVALID`, `VENUE_NOT_PARTNER` / 1단계: `CATEGORY_DISABLED`
    - `VENUE_APPROVAL_REQUIRED`: 2단계의 Request a place 탭(S4b 링크)과 안내 문구. `HOST_VERIFICATION_REQUIRED`: 호스트 인증 게이트. `AUTH_REQUIRED`: 로그인 시트. `TERMS_UPDATED`: 약관 동의 시트(입력은 그대로, 동의 후 다시 누른다)
  - 요약 아래 호스트 안내: "As a host, you're a member meeting others, not a guide or a business. Don't ask for or take money from the people who join." + "Read the Terms"(`/terms`). 체크박스는 없다.
    - 그 밖(`ADULT_REQUIRED`, `PROFILE_INCOMPLETE`, 시스템 오류)은 5단계에 머물며 문구를 보인다
- 구현 메모(JT-703, 승인 요청으로 개설)
  - `/slots/new?request={id}`: 내 미사용 승인 요청이고 그 카테고리와 장소가 지금 보이면 2단계 Confirmed places에서 그 장소가 선택된 상태로 시작한다. 시간·인원 제한은 JT-303·304 규칙을 그대로 쓴다.
  - 요청을 쓸 수 없으면(형식이 틀림, 남의 요청, 이미 사용, 취소, 만료) 1단계에서 "This approved request can't be used anymore. …" 안내를 보이고, 카테고리를 고르면 사라진다.
  - 5단계: 비제휴 장소면 "people check in with a code you show them"(체크인 방식은 서버가 `host_code`로 정한다, BR-21), 승인 요청을 쓰면 "It works for one table." 안내. 자동 취소 안내는 `non_partner_rules` 값(3시간).
  - 성공하면 요청은 `used_slot_id`가 채워져 My 카드가 "Table created"가 되고, 같은 요청으로는 다시 열 수 없다(위 안내). 서버의 `APPROVAL_OUT_OF_RANGE`는 JT-305대로 3단계에서 승인 시간대·최대 인원과 함께 보인다.

- **장소 단계(2단계) 탭:** *Partner places*(제휴 장소: 혜택, 테이블 QR), *Confirmed places*(운영자가 점포에 확인해 둔 비제휴 장소: 점포가 상시 허용한 곳, 또는 내 승인된 요청의 장소), *Request a place*(S4b). 비제휴를 허용하지 않는 카테고리(주점, 투어·공연)에서는 *Request a place* 탭을 숨긴다.
- 승인된 요청의 장소를 고르면 시간 단계에서 **승인된 시간대와 최대 인원**을 안내하고 범위 밖은 선택하지 못하게 한다. 서버가 최종 검증한다(`APPROVAL_OUT_OF_RANGE`).
- 날짜·시간 선택기는 카테고리 규칙의 **최소 여유 시간 ~ 최대 여유 시간** 범위로 제한한다(제휴 다이닝은 3시간 ~ 72시간이 시작값). 비제휴 장소는 최소 여유가 더 길고 인원 미달 자동 취소가 시작 3시간 전이라는 점을 5단계 확인 화면에 안내한다(자동 취소 시각은 `confirm_hours_before` 값).
- 오류: `VENUE_BUSY`, `START_TOO_SOON`, `START_TOO_FAR`, `END_TOO_LATE`, `TIME_CONFLICT`, `APPROVAL_OUT_OF_RANGE`는 해당 단계로 돌아가 입력 옆에 문구를 표시한다. `VENUE_APPROVAL_REQUIRED`는 S4b로 안내한다.
- 성공: 토스트 "Table created" 후 상세 화면으로 이동.

### S4b. 비제휴 장소 요청 (`/slots/request`, 바텀시트)

제휴 장소가 필요한 모임(현재 한식 백반)에서 호스트가 **본인이 봐 둔 비제휴 식당**을 쓰고 싶을 때, 운영자가 점포에 확인해 주는 흐름이다. **승인은 개설 전에 받는다.** 호스트 인증이 필요하며(없으면 인증 게이트), 비제휴를 허용하지 않는 카테고리에서는 이 화면에 들어올 수 없다.

```
 Request a place
 We'll check with the restaurant for you.
 Place name            [______________]   required
 Address or map link   [______________]
 When                  (date) (time)      Request by: {start - 24 hours}
 Group size            [ - 4 + ]
 Note for our team     [______________]   Please don't include personal details.
 [ Send request ]
 Prefer a sure thing?  (partner places open then: 2 to 3 suggestions)
```

- 마감: 희망 시작 24시간 전까지(`REQUEST_TOO_SOON`), 최대 여유 이내(`START_TOO_FAR`).
- 안내 문구: "We contact the restaurant for you. We only share the group size, the time and your first name. You pay the restaurant directly; JoinTable doesn't take payments."
- 대체안: 같은 지역·시간의 제휴 장소 2~3곳을 함께 보여준다(요청 성사 여부가 불확실하므로).
- 처리 중 요청이 2건이면 `TOO_MANY_REQUESTS`와 함께 기존 요청 목록으로 안내한다.
- 구현 메모(JT-701)
  - 진입: 개설 2단계 "Request a place" 탭의 링크 `/slots/request?category=<code>`. 카테고리가 없으면 비제휴 요청을 받는 활성 카테고리가 하나뿐일 때 그것을 쓴다. 요청을 받지 않거나(`allow_non_partner_venue=false`, 예: `dining_drink`) 꺼진·모르는 카테고리면 "You can't request a place for this kind of table" + `NON_PARTNER_NOT_ALLOWED` 문구 + "Back to hosting". 비로그인·온보딩 전은 개설과 같은 안내, 호스트 인증이 필요하면 인증 게이트.
  - 입력: Place name(필수, 120자), Address or map link(선택. `http(s)://`로 시작하면 `p_place_link` 500자, 아니면 `p_place_address` 300자), When(날짜 칩 + 30분 단위 시각, 서울 시간. 요청 마감 `non_partner_rules.request_lead_hours`와 `rules.max_lead_hours`·`latest_end_local` 안의 시각만 고를 수 있다), 고른 시각 아래 "Request by {시작 − request_lead_hours}", Group size(2~12, 기본 카테고리 `default_min`), Note for our team(500자, "Please don't include personal details.").
  - 시각 목록은 브라우저 시계로 마운트 뒤에 만든다(서버 렌더와 어긋나지 않게).
  - 오류 위치: 길이 초과·필수 누락은 Zod가 먼저 막고 칸 아래에 문구(첫 오류 칸으로 포커스). `REQUEST_TOO_SOON`·`START_TOO_FAR`는 시간 입력 아래(`aria-describedby`로 연결), `TOO_MANY_REQUESTS`는 버튼 위에 문구 + "See my requests"(`/my`), `INVALID_INPUT`과 그 밖의 코드는 버튼 위 문구.
  - 보내면 같은 화면이 "Request sent" / "We'll check with the restaurant and let you know in Alerts. You can host there once they say yes." + "See my requests"(`/my`) · "Back to tables"로 바뀐다.
  - 대안: "Prefer a sure thing?" 아래 같은 지역(숙소 컨텍스트면 숙소의 지역, 도보 시간순 → 이름순, 지역 컨텍스트면 그 지역, 없으면 전체)의 제휴 장소 중 카테고리 허용 유형 3곳과 "Host at a partner place"(`/slots/new`). 영업시간 데이터가 없어 시간으로 거르지 않는다. 없으면 영역을 숨긴다.
- **요청 상태 화면:** My 상단의 "Place requests" 영역에 요청별 카드를 둔다.

| 상태 | 표시 (RequestStatusPill) | 행동 |
|---|---|---|
| `new` | Waiting for review | "Cancel request" |
| `contacting` | Checking with the venue | "Cancel request" |
| `approved`(미사용) | Approved: {venue}, {시간대}, up to {n} people. Host before {approved_end} | **"Host a table here"** (S4, 장소 선택됨), "Cancel request"(취소하면 "We'll let the restaurant know" 안내) |
| `approved`(사용됨) | Table created | 상세로 이동 |
| `rejected` | 사유 문구(아래) + 제휴 장소 대안 2~3곳 | "Browse partner places" |
| `expired` / `cancelled` | Expired / Cancelled | |

거절 사유 문구

| 사유 코드 | en | ko |
|---|---|---|
| `closed` | The place is closed at that time. | 그 시간에는 문을 닫아요. |
| `no_group` | The place can't take a group then. | 그 시간에는 단체를 받기 어렵대요. |
| `too_far` | That place is outside our current area. | 아직 서비스 지역이 아니에요. |
| `type_not_allowed` | We can't host tables at this kind of place yet. | 아직 이런 종류의 장소는 지원하지 않아요. |
| `no_answer` | We couldn't reach the place in time. | 시간 안에 점포와 연락이 닿지 않았어요. |
| `other` | We couldn't confirm this place. | 이 장소를 확인하지 못했어요. |

- 요청 결과는 알림(S7)으로도 알린다. 승인된 요청은 승인 시간대가 끝나면 만료되므로 남은 시간을 카드에 표시한다.
- 구현 메모(JT-702, My "Place requests")
  - 보이는 요청: 진행 중(new, contacting, 미사용 approved)은 항상, 끝난 요청(사용됨, 거절, 만료, 취소)은 마지막 변경(`updated_at`) 후 14일까지. 진행 중 먼저, 그다음 최근 변경 순, 최대 10개. 없으면 영역을 숨긴다. 일정이 없어도 요청이 있으면 빈 화면 대신 요청과 Upcoming을 보인다.
  - 카드: 장소 이름, "{요청 시각}, {n} people", RequestStatusPill(new "Waiting for review"(Hourglass), contacting "Checking with the venue"(Clock), approved "Approved", used "Table created", rejected "Not available", expired "Expired", cancelled "Cancelled").
  - approved: "{venue}, {승인 시간대}, up to {n} people" / "Host before {승인 종료} ({남은 시간} left)", "Host a table here"(`/slots/new?request={id}`, 장소 미리 선택은 S4 JT-703 메모), "Cancel request". 승인 시간대가 지났는데 만료 처리 전이면 만료로 보인다.
  - used: "See your table"(`/slots/{id}`), 취소 없음. rejected: 사유 문구 + "Partner places nearby"(요청 시트와 같은 기준 3곳) + "Browse partner places"(`/slots/new`).
  - 취소: 확인 시트 "Cancel this request?" / "We'll stop checking with the restaurant."(승인된 요청은 "We'll let the restaurant know.") / "Cancel request" · "Keep request". 성공 토스트 "Your request is cancelled." 실패는 오류 토스트(`REQUEST_NOT_CANCELLABLE` 등). 결과와 관계없이 다시 조회한다.
  - 요청 조회가 실패하면 이 영역에만 "We couldn't load your place requests."를 보이고 일정은 그대로 보인다.

### S5. 내 일정과 체크인 (`/my`)

```
 Upcoming
 ┌ 18:30  Samgyeopsal night in Yeonnam  ( Confirmed ) ┐
 │ Today, in 2 h 10 min                               │
 │ [ Check in ]   (활성: 시작 30분 전부터)             │
 │ [ ] Share my accounts   [ Leave this table ]       │
 └────────────────────────────────────────────────────┘
 Past
 (완료/취소/no-show 목록, 리뷰 요청 배지)
```

- 체크인 버튼은 확정(confirmed/full) 상태의 슬롯에서, 시작 30분 전부터 종료까지만 활성화된다. 비활성일 때는 사유 문구("Check-in opens at 18:00").
- 체크인 방식은 **슬롯의 `checkin_method` 값**으로 정한다(카테고리가 아니다). 제휴 장소만 `venue_qr`, 비제휴 장소와 투어·공연은 `host_code`.
- **venue_qr (제휴 다이닝):** 카메라 스캔 화면 → 스캔 결과를 서버 Route Handler로 전송 → 서명·참가자·시간 창 검증 후 `perform_check_in`(service role). 카메라 권한이 거부되면 "Allow camera access to scan the table's QR code" 안내와 설정 링크를 보여준다.
- `host_code` 슬롯은 **체크인 인원이 최소 인원에 도달해야** 방문 인증이 올라간다. 도달 전에는 "Your visit counts once {n} people have checked in."을 보여준다.
- **host_code (비제휴 다이닝, 투어, 공연):**
  - 호스트: "Show check-in code" 버튼 → `issue_checkin_code` → 6자리 코드를 큰 글씨로, 10분 카운트다운과 "New code" 버튼.
  - 참가자: 숫자 키패드 6칸 입력 → `check_in_with_code`. 시도 횟수 제한 시 "Too many attempts. Wait a minute and try again."
- **체크인 성공 화면:** 중앙 정렬, "You're checked in" + 현재 체크인 인원("3 of 4 checked in") + 혜택 카드.
- **혜택 카드**

| 상태 | 표시 |
|---|---|
| locked | "Check in with N more people to unlock this benefit." |
| active | 혜택 문구(다국어) + 버튼 "Show to staff" |
| used | "Used at 19:12" |

  "Show to staff"는 전체 화면으로 혜택 문구와 현재 시각(초 단위)을 보여준다. 사용 처리는 직원 확인 후 **서버가 기록**하며(`redeem_benefit`), 스크린샷으로는 재사용할 수 없다.
- 리뷰: 종료 후 "How was your table?" 별점 + 태그, 참가자별. 건너뛸 수 있다.

- 구현 메모(JT-604, 리뷰)
  - 여는 곳: Past 목록에서 아직 평가하지 않은 사람이 있는 모임 행에 "Rate people"(스크린리더 "Rate people from {title}"). `list_my_review_targets` 한 번으로 모은다. 이 조회가 실패해도 일정은 보이고 버튼만 빠진다.
  - 시트: 제목 "How was your table?"(투어·공연은 group), 설명 "Rate the people you met. Only you can see your ratings. You can skip anyone." 사람마다 이름(호스트는 "Host" 칩), 별 5개(라디오, "Rating for {name}"), 별점을 준 뒤에만 태그 칩 8개(긍정 Friendly, On time, Good conversation, Respectful, Helped with language / 부정 Late, Rude, Hard to reach)와 "Skip {name}".
  - "Send ratings"는 한 명 이상 평가해야 켜진다("Rate at least one person to send."). "Not now"는 닫기만 한다. 아래에 "If something went wrong, report it from the table page."
  - 보내면 "Thanks. Your rating(s) was/were sent." + "Done"(닫으면 목록을 다시 조회). 건너뛴 사람은 기한 안에 다시 "Rate people"로 평가할 수 있다.
  - 오류: `REVIEW_CLOSED`, `ALREADY_REVIEWED`는 문구, 나머지는 기본 문구. 입력은 그대로 둔다.
  - 평가는 작성자만 본다. 받은 사람에게 알림이나 화면은 없다(매너 점수만 바뀐다).

- 구현 메모(JT-401, 내 일정)
  - 목록은 `src/lib/my/schedule.ts`(사용자 세션, RLS). Upcoming: 참여 중(joined/checked_in)이고 모임이 open/confirmed/full이며 아직 끝나지 않은 것(이른 순). Past: 끝났거나(종료 시각 경과, completed) 취소된 모임(최근 30개). 내가 나간 모임은 모임 자체가 취소된 경우만 Past에 보인다. Past 표시는 No-show(참가 노쇼) > Cancelled(모임 취소) > Completed.
  - 카드: 시작 시각, "Today, in 2 h 10 min"(시작 후 "Happening now"), 상태 알약, 제목(상세 링크), 장소, 호스트면 "You're hosting this table", 체크인 버튼, SNS 공개 토글(상세와 같은 규칙), "Leave this table"(체크인 후에는 숨김, 모임이 취소되면 이 화면을 다시 조회).
  - 체크인 버튼 판단은 `src/lib/my/checkin.ts`: 확정(confirmed/full) + 시작 30분 전~종료 + 참여 중. 비활성 사유는 "Check-in opens once the table is confirmed." / "Check-in opens at 18:00."(다른 날이면 "Check-in opens Tomorrow at 18:00.") 체크인 후에는 "You're checked in".
  - 시각은 기기 시계로 다시 계산한다(`useClock`: 다음 분 또는 체크인 창이 열리는 순간). 상태·좌석은 slots Realtime으로 갱신한다.
  - 활성 버튼은 `/slots/{id}/check-in`으로 간다. 이 화면은 JT-403(QR)·JT-404(코드) 전까지 임시 화면이다.
  - "Place requests" 영역은 자리만 잡아 두었다(JT-702).
  - 상태: 로딩(스켈레톤), 비로그인(로그인 시트, 로그인 후 /my), 오류(다시 시도), 일정 없음("Find a table"), Upcoming만 비었으면 한 줄 안내.

- 구현 메모(JT-403, QR 체크인 `/slots/{id}/check-in`)
  - 서버가 내 참가 정보(세션, RLS)로 상태를 정한다: 비로그인(로그인 시트) / 참여 중 아님("You're not part of this table.") / 체크인 완료("You're checked in") / 창 밖·확정 전(내 일정과 같은 사유 문구) / `host_code` 모임(코드 안내, 입력은 JT-405) / `venue_qr`이고 창 안이면 스캔.
  - 스캔: 화면에 들어오면 후면 카메라를 켠다. QR을 읽으면 카메라를 끄고 서버로 보낸다(02 3.1 Route Handler). 실패하면 문구 + "Scan again", 성공하면 "You're checked in"(이미 체크인이면 보조 문구). 성공 화면의 인원·혜택 카드는 JT-406.
  - 카메라 권한 거부: "Allow camera access to scan the table's QR code" + 브라우저의 사이트 설정에서 카메라를 허용하라는 안내 + "Try again". 웹에서는 브라우저 설정 화면으로 바로 가는 링크를 만들 수 없어 안내 문구로 대신한다. 카메라가 없거나 쓸 수 없으면 "We can't use the camera here".
  - QR 인식: `BarcodeDetector`가 QR을 지원하면 그것을, 아니면 jsQR(스캔 화면에서만 불러옴, iOS Safari 등).

- 구현 메모(JT-404, 호스트 체크인 코드)
  - 내 일정 카드에 "Show check-in code"(보조 버튼). 내가 호스트이고 `host_code` 모임이며 확정(confirmed/full)됐고 체크인 창(시작 30분 전~종료) 안일 때만 보인다(`hostCodeAvailable`, G9). 창이 열리는 순간 카드가 다시 계산한다(useClock).
  - 바텀시트: 6자리를 `text-code`(48px, 고정폭 숫자)로, 스크린리더에는 한 자리씩 읽히게. "Expires in 9:42" 카운트다운(1초 갱신), 0:00이 되면 "This code has expired. Get a new code to keep checking people in."과 "New code"(주 버튼으로 바뀜).
  - 시트를 닫았다 다시 열면 유효한 동안 같은 코드를 보여 준다(다시 발급하면 참가자가 입력 중인 코드가 무효가 되므로). 새로 발급은 "New code"만.
  - 호스트는 코드를 받는 순간 체크인된다(JT-404b). 창이 열려 있으면 호스트 카드에는 "Check in" 대신 코드 버튼만 있고, 시트에 "You're checked in too."가 보이며 카드가 "You're checked in"으로 바뀐다. 호스트가 체크인 화면 주소로 들어오면 "You check in when you show the check-in code from My schedule."
  - RPC가 만료 시각을 돌려주지 않아 카운트다운은 받은 순간부터 10분(`CHECKIN_CODE_TTL_MS`, SQL 값과 같은지 테스트로 확인). 만료 판단은 서버가 한다.

- 구현 메모(JT-405, 참가자 코드 입력)
  - `host_code` 모임의 참가자가 체크인 화면에 들어오면 "Enter the 6-digit code from your host"와 6칸 입력. 입력란 하나를 6칸 모양으로 그려 붙여넣기·문자 자동 채우기(`autocomplete="one-time-code"`)가 그대로 동작한다. 숫자 키패드(`inputmode="numeric"`), 숫자만 받고 6자리가 차면 바로 보낸다("Check in" 버튼도 있음).
  - 실패하면 칸을 비우고 입력란으로 돌아가 오류 문구(4절 `INVALID_CODE`, `RATE_LIMITED`, `CHECKIN_METHOD_MISMATCH` 등).
  - 성공: "You're checked in". 체크인 인원이 최소 인원 미만이면 "Your visit counts once {n} people have checked in."(BR-22, n = 최소 인원). 이미 체크인이었으면 보조 문구. 인원·혜택 카드는 JT-406.
  - `venue_qr` 모임에는 코드 입력이 없다(스캔만). 체크인 방식은 생성 후 바뀌지 않는다(DB 트리거).

- 구현 메모(JT-406, 체크인 성공 화면과 혜택 카드)
  - 스캔·코드 입력이 성공하면 화면을 다시 조회(`router.refresh`)해 서버가 성공 화면을 그린다. 이미 체크인한 사람이 들어와도 같은 화면이다.
  - "You're checked in" + "3 of 4 checked in"(체크인 인원 `slots.checked_in_count` / 참여 인원 `joined_count`). 인원은 slots Realtime으로 갱신하고 `aria-live`로 알린다. `host_code` 모임은 인원이 최소 인원 미만인 동안 방문 인증 안내를 함께 보인다.
  - 혜택 카드(장소의 활성 혜택마다, 기준 인원이 낮은 순): locked "Check in with 1 more person to unlock this benefit."(남은 인원은 실시간 인원으로 계산, 회색) / active(soju 테두리) + "Show to staff" / used "Used at 19:12"(서울 시각, 회색, 버튼 없음). 문구는 내 언어 → en → ko 순으로 고른다.
  - 실시간 인원이 잠긴 혜택의 기준에 닿으면 화면을 다시 조회해 내 `benefit_redemptions`를 다시 읽는다(발급은 `perform_check_in`이 같은 트랜잭션에서 한다).
  - 기준을 넘었는데 내 발급 행이 없는 혜택(체크인 뒤에 생긴 혜택 등)과 유효 기간 밖의 잠긴 혜택은 보이지 않는다. 발급된 혜택은 기간이 끝나도 보인다(사용 가능 여부는 직원 확인 때 서버가 판단, JT-407).
  - "Show to staff": 전체 화면(포커스 트랩, Esc·닫기 버튼)에 장소 이름, 혜택 문구, 초 단위 현재 시각(`text-code`, 1초 갱신)과 "The clock moves every second so staff can tell this screen is live." 사용 처리는 JT-407(직원 확인 후 서버).

- 구현 메모(JT-407, 직원 확인. D-14: 참가자 화면에 직원이 PIN 입력)
  - "Show to staff" 화면 아래에 "For staff" 칸: "Staff PIN" 입력(가린 숫자 6자리, `inputMode=numeric`, 자동 완성 끔)과 "Confirm". 화면 언어가 한국어가 아니면 라벨과 안내("Staff: enter this place's 6-digit PIN …")를 한국어로 한 줄 더 보인다(직원용).
  - 성공: "Confirmed. This benefit is now used." + "Done". 닫으면 화면을 다시 조회해 카드가 used("Used at 19:12")로 바뀐다.
  - 실패 문구(입력은 비우고 다시 포커스): 형식 "Enter the 6-digit PIN." / 틀림 "That PIN isn't right. Staff can try again." / 장소 PIN 없음 "This place hasn't set up a staff PIN yet …" / 한도 초과 "Too many tries. Wait a few minutes and try again." / 이미 사용 `errors.rpc.ALREADY_REDEEMED_OR_INVALID`.
  - 화면은 보조 수단이고 판단은 서버(02 3.2 앱 계층)가 한다.

### S6. 신뢰 인증 (`/me/trust`)

```
 Verification
 Hosts must verify. Guests can, to build trust.
 ┌ Social accounts ─────────────────┐
 │ Instagram  @anna.kr   Verified   │
 │ TikTok     @anna      Not verified  [Verify]
 │ [ Add an account ]               │
 └──────────────────────────────────┘
 ┌ Identity ────────────────────────┐
 │ Phone   Not verified  [Verify]   │
 │ ID      Not verified  [Verify]   │
 │ We don't store your ID details, only that you passed.
 └──────────────────────────────────┘
 Who can see my accounts
 Only people at a table where you turned on sharing.
 Hosts who share are visible to signed-in users before they join.
```

- 계정 추가: `upsert_social_link`(동의 체크 필수). 삭제: `remove_social_link`(삭제하면 모든 모임의 공개가 꺼진다고 안내).
- 계정 ID를 바꾸면 인증이 초기화된다고 입력 옆에 안내한다.
- "Not verified" 상태의 계정도 호스트 자격이 된다(D-21). 미인증 계정이 있으면 "Verify an account to show a verified badge to guests."를 보인다.
- 인증 시작은 OAuth(X만, D-6, JT-503) 또는 운영자 수동 확인 요청(JT-502). 완료는 서버가 기록한다.
- 본인 인증은 외부 인증 사업자(Veriff, D-5) 화면으로 이동하고, 완료 웹훅이 결과만 저장한다. 휴대폰 인증은 MVP에서 뺐다.

- 구현 메모(JT-501, `/me/trust`)
  - 서버가 세션으로 내 `social_links`(platform, handle, verification)와 `identity_verifications`(method)를 읽는다(본인 행만, RLS, `src/lib/trust/`).
  - 맨 위에 호스트 자격 한 줄(D-21, JT-310): 인증된 SNS(`verified_oauth`/`verified_manual`)나 신분증 인증이 있으면 "You can host tables. Guests see a verified badge.", 미인증 SNS만 있으면 "You can host tables. Guests see "Account not verified" until you verify.", 아무것도 없으면 "You can't host yet. Add a social account or verify your ID to host." 표시용이고 개설 가능 여부는 `create_slot`이 판단한다.
  - SNS 계정: 플랫폼, @계정 ID, "Verified"/"Not verified", 수정·삭제 아이콘 버튼. 미인증 계정이 있으면 "Verify an account to show a verified badge to guests." 플랫폼 순서는 `SOCIAL_PLATFORMS`.
  - 추가(바텀시트): 아직 연결하지 않은 플랫폼만 고른다(같은 플랫폼은 수정으로). 수정: 플랫폼 고정, "If you change the account ID, it goes back to Not verified." 저장할 때마다 동의 체크(02 2.5 `p_consent`). 저장·삭제 후 화면을 다시 조회한다.
  - 삭제 확인: 마지막 계정이면 "This is your only account, so sharing turns off at every table.", 아니면 "It won't be shown at any table anymore."
  - 점포 호스트(JT-312a, D-21a, 02 2.16): SNS 계정 아래 "Store hosting" 카드. 없으면 소개와 "Host as a store", 있으면 점포 이름, 유형, 지역과 주소, 주소 링크(종류 이름, 새 탭), "People who are signed in can see your store link before they join your tables.", "Edit store"·"Stop hosting as a store".
    - 시트: Store name, Store type(음식점·주점·호텔·게스트하우스), Area, Address, Map link or website(도움말 "Google Maps, Naver Map, KakaoMap or your https website. Short links aren't accepted."). 앱이 Zod로 먼저 검사하고 서버(`store_url_kind`)가 다시 검사한다. 주소 오류는 입력 옆(`INVALID_STORE_URL`).
    - 해제 확인: "You can't open tables at your store anymore. Past tables stay." 열린 모임이 있으면 `STORE_HAS_TABLES` 문구.
    - 제휴 장소에 연결되면(JT-312b) 카드에 `Handshake` 아이콘과 "Linked to {place}, a JoinTable partner. Tables you host there use its QR check-in and benefits, and guests see a Partner store badge." 줄(`store-partner`). 호스트 자격 줄은 확인된 호스트로 바뀐다.
  - 본인 인증(JT-504, D-5 Veriff, 02 3.20): ID 상태 한 줄(휴대폰 줄은 없다. MVP에서 뺐다)과 "We don't store your ID details, only that you passed."
    - 미인증이고 서버에 Veriff 설정이 있으면 "Verify your ID" 버튼 → 서버가 세션을 만들고 Veriff 화면으로 이동(누르는 동안 "Opening…"). 설정이 없으면 "ID verification isn't available yet."
    - Veriff에서 돌아오면(`?identity=submitted`) 결과가 오기 전까지 "We're checking your ID. This usually takes a few minutes." 사람 검토 중(`review`)이어도 같은 문구이고 버튼은 숨긴다.
    - 다시 찍기 요청: "We need clearer photos. Try again with your passport or ID card." 거절: "We couldn't verify your ID. You can try again." 두 경우 버튼은 "Try again".
    - 시작 실패: 로그인 필요, 1시간 5회 초과("You've tried a few times already. Try again in an hour."), 정지된 계정, 기타.
  - 수동 인증(JT-502, D-12, 02 2.15): 미인증 계정 행 아래에 "Verify" 버튼. 누르면 코드를 받아(이미 유효한 코드가 있으면 그 코드) 바텀시트 "Verify your {platform} account"를 연다.
    - 시트: 코드(큰 글씨, "Copy code"), 단계 3개("Add this code to your {platform} bio for @{handle}." / "Make sure the account is public so we can see it." / "Then tap the button below. We usually check within a day."), "This code works until {날짜}.", "Once you're verified, you can remove the code from your bio." 하단 버튼 "I've added the code" → `submit_social_verification` → 토스트 "Thanks. We're checking your profile and will let you know."
    - 확인 중(`pending`): 행에 "Checking" 알약(모래시계 아이콘)과 "See code". 시트는 같은 코드와 "We're checking @{handle}. Keep the code in your bio until we're done."(보낼 버튼 없음).
    - 거절: "We couldn't verify this account: {사유}. You can try again." + Verify(새 코드). 사유 4종(코드 없음, 계정 없음, 비공개, 기타). 만료: "Your code expired. Get a new one to try again."
    - LINE·KakaoTalk·WeChat: 버튼 없이 "{platform} accounts can't be verified here yet."(공개 프로필이 없어 운영자가 확인할 수 없음)
    - 결과 알림은 인앱 + 이메일(S7).
  - OAuth 인증(JT-503, D-6, 02 3.19): 서버에 X 설정이 있으면 미인증 X 계정 행에 "Verify with X"(링크, 이름 "Verify your X account by signing in to X"). 이때 코드 방식 버튼은 "Use a code instead"(조용한 버튼)로 바뀌어 대안으로 남는다. X 로그인 후 돌아오면 맨 위에 결과 한 줄(`role="status"`):
    - 인증됨: "Your account is verified."
    - 다른 계정: "You signed in to a different account than the one saved here. Sign in with that account, or edit the account ID and try again."(저장된 계정 ID는 바꾸지 않는다)
    - 취소: "Verification was cancelled. Your account isn't verified yet."
    - 실패: "We couldn't verify your account. Try again, or use a code instead."
  - 상태: 로딩(스켈레톤), 비로그인(로그인 시트, 로그인 후 /me/trust로), 오류(다시 시도). 개설 의도가 있으면 "Back to hosting"(JT-301).

### S7. 알림 (`/notifications`)

- 이메일(JT-605): 확정, 자동 취소, 호스트 승계, 장소 요청 결과(승인·거절·만료), SNS 인증 결과(JT-502)는 인앱과 같은 문구로 이메일도 보낸다(02 3.8). 제목은 알림 문구, 본문은 문구 + "Open JoinTable" 링크(알림의 이동 위치) + "Turn off email alerts in Me" + 원클릭 수신 거부. 사용자 앱 언어(`users.locale`), 없으면 영어. 하루 넘게 밀린 알림은 보내지 않는다.
- Me 화면(로그인 시) "Email alerts" 카드: 스위치 "Email me about my tables"(기본 켜짐), 설명 "When a table is confirmed or cancelled, when you become the host, and when a place request is answered." 바꾸면 토스트 "Email alerts are on/off.", 실패하면 카드 아래 오류 문구. 응답 뒤에 값이 바뀐다.

| 타입 | 문구 (en) | 이동 |
|---|---|---|
| slot_confirmed | "Your table is confirmed: {title}" | 상세 |
| slot_unconfirmed | "Someone left. {title} needs {n} more to stay confirmed." | 상세 |
| slot_auto_cancelled | "{title} was cancelled because not enough people joined." | 피드 |
| slot_cancelled | "{title} was cancelled. Sorry for the change of plans. Find another table." (운영자 강제 취소 JT-804, 사유는 알리지 않는다) | 피드 |
| host_promoted | "You're now the host of {title}." | 상세 |
| reminder | "{title} starts at {time}. Check in at the place from 30 minutes before." `{time}`은 서울 시각 "18:30". 모임을 읽을 수 없으면 "{title} starts soon." 확정 모임에만 시작 2시간 전에 한 번(I-7, 인앱 + 이메일) | My |
| venue_request_approved | "Good news. {venue} confirmed your group. Host your table now." | My(요청 카드), S4 |
| venue_request_rejected | "We couldn't get {place}. Here are other places." | My(요청 카드) |
| venue_request_expired | "Your place request expired." | My(요청 카드) |
| social_verification_approved | "Your {platform} account is verified. You can host tables now." (JT-502) | 신뢰 인증 `/me/trust` |
| social_verification_rejected | "We couldn't verify your {platform} account. See what to fix." | 신뢰 인증 `/me/trust`(사유 표시) |

읽지 않은 알림은 왼쪽에 `indigo-600` 점과 굵은 제목. 상단 "Mark all as read". 빈 상태: "No alerts yet. We'll tell you when a table is confirmed or changes."

- 구현 메모(JT-601)
  - 서버가 세션으로 내 알림 최근 50개를 읽는다(최신순). payload에는 id만 있어 모임 제목(`slots`), 장소 이름(`venues`), 요청 장소 이름(`venue_requests.place_name`)을 함께 읽는다(`src/lib/notifications/`). 읽을 수 없으면 제목은 "your table/group", 장소는 "the place"로 대신한다. 문구의 table/group은 카테고리 그룹 값으로 고른다.
  - 이동: 상세 `/slots/{id}`, 피드 `/`, My `/my`. `venue_request_approved`는 "Host your table now"이므로 개설 화면 `/slots/new`(S4의 승인된 요청 탭)로 간다. 거절·만료는 `/my`(요청 카드는 JT-702).
  - `slot_unconfirmed`의 {n}은 알림에 저장되지 않아 지금 모임 값(최소 인원 − 참여 인원, 최소 1)으로 계산한다.
  - 알 수 없는 타입이나 payload가 맞지 않는 알림은 "You have an update."로 보이고 이동하지 않는다(누르면 읽음 처리만).
  - 실시간: 내 `notifications` 변경(추가·읽음)을 구독하고, 바뀌면 화면을 다시 조회한다. 새 알림은 최신순이라 맨 위에 나타난다.
  - 읽음: 알림을 누르면 그 알림의 `read_at`을, "Mark all as read"는 내 읽지 않은 알림의 `read_at`만 채운다(02 7절, 칸 단위 GRANT). 실패하면 "We couldn't mark that as read. Try again."
  - 탭바 Alerts 아이콘에 읽지 않은 수 배지(`indigo-600`, 10개 이상은 "9+"). 스크린리더에는 "Alerts 2 unread alerts". 내 알림 변경을 구독해 다시 센다.
  - 시각은 "Today 18:30"(서울 기준, 카드와 같은 날짜 라벨).
  - 상태: 로딩(스켈레톤), 비로그인(로그인 시트, 로그인 후 /notifications), 오류(다시 시도), 빈 목록.

### S8. 신고와 차단 (바텀시트)

- 신고 사유: Harassment, Felt unsafe, No-show, Fake profile, Spam, Social media misuse, Other. 선택 후 자유 입력(선택). 버튼 "Send report".
- 신고 후: "Thanks. We'll review this." + "Block this person" 제안.
- 차단: 확인 시트 "Block {first name}? You won't be matched at the same table." 차단 관계는 서로 보이지 않으며, **상대에게 사유를 노출하지 않는다**.
- 차단 목록은 Me에서 관리(해제 가능).

- 구현 메모(JT-602, 신고)
  - 여는 곳: 상세 `⋯` 메뉴의 Report(모임 신고, 대상 사람 없음, 제목 "Report this table/group")와 참가자 행의 깃발 버튼(그 사람 신고, "Report {first name}"). 행 버튼은 로그인 사용자에게만, 본인 행에는 없다. 비로그인이 메뉴의 Report를 누르면 로그인 시트.
  - 사유는 라디오 7개(DB 값 harassment, unsafe, no_show, fake_profile, spam, sns_misuse, other 순). 고르기 전에는 "Send report"가 비활성이고 "Choose what happened to send a report."와 연결된다.
  - 자유 입력은 선택, 500자까지(글자 수 표시), "Don't include phone numbers or other personal details."
  - 보내면 같은 시트가 "Thanks. We'll review this."와 "Done"으로 바뀐다. 사람 신고면 차단 제안이 함께 나온다(JT-603 메모).
  - 쓰기: Server Action → 사용자 세션으로 `reports` insert(본인 `reporter_id`, RLS). 실패는 기본 오류 문구(DB 오류를 드러내지 않음). 본인 신고는 서버가 거부한다.

- 구현 메모(JT-603, 차단)
  - 여는 곳: **사람 신고를 보낸 뒤에만.** 완료 화면에 "Block {first name}"(모임 신고에는 없음) → 같은 시트가 확인 단계 "Block {first name}?" / "You won't be matched at the same table(group). We won't tell them." / "Block" · "Cancel"로 바뀐다. Cancel은 완료 화면으로 돌아간다.
  - 차단하면 "{first name} is blocked. You can unblock them in Me." 실패는 기본 오류 문구.
  - 차단 목록: `/me/blocks`("Blocked people"), Me 화면에서 링크 한 줄. 행은 first name(없으면 "Someone")과 "Blocked Dec 19"(서울 날짜), "Unblock"(스크린리더 "Unblock {name}"). 해제는 확인 없이 바로, 토스트 "{name} is unblocked." 후 다시 조회. 실패는 그 행 아래 기본 오류 문구.
  - 상태: 로딩(스켈레톤), 비로그인(로그인 시트, 로그인 후 /me/blocks), 오류(다시 시도), 빈 목록("You haven't blocked anyone").
  - 차단된 쪽이 합류하면 `NOT_AVAILABLE` 기본 문구만("This table isn't available to you."). 차단 사실은 어디에도 나오지 않는다.

### S11. 약관·처리방침과 다시 동의

- `/terms`(Terms of Use), `/privacy`(Privacy Policy): 로그인 없이 읽는 정적 화면. 맨 위에 초안 표시("Draft. This text hasn't been reviewed by a lawyer yet…", `role="note"`), 버전("Version 2026-12-draft"), 절 제목(h2)과 본문. 본문은 `messages` `legal.terms.sections` / `legal.privacy.sections`, 절 순서는 `src/lib/legal/documents.ts`. 모르는 항목(책임 범위, 보관 기간, 맡기는 곳 목록, 문의처)은 "[To be added after legal review]"로 비워 둔다(D-11).
- 본문 컴포넌트 `LegalDocument`를 페이지와 동의 화면의 펼쳐 보기(`LegalReader`)가 함께 쓴다.
- **다시 동의(로그인 시트의 consent 단계):** 제목 "We updated our Terms", 안내 "We changed our Terms and Privacy Policy. Read them, then accept to keep joining and hosting tables." 체크 2개(각각 펼쳐 보기) + "Accept and continue"(둘 다 체크해야 활성, 이유 문구). 호출: `accept_legal`(02 2.1a). 마치면 서버 화면을 다시 읽고 보존한 의도를 이어서 실행한다.
- 언제 보이나: 동의한 버전이 현재와 다를 때(기록 없음 포함). 개설(`/slots/new`)과 장소 요청 진입은 빈 상태 "Accept the updated Terms to host" + "Review the Terms"(시트 열기). 참여는 `TERMS_UPDATED`를 받으면 시트를 연다. 로그인 후 의도를 재개할 때도 먼저 연다. 온보딩 전·정지는 기존 상태가 먼저다.
- 알림 메일 하단에 "Privacy Policy: {url}" 링크(`/privacy`).
- 링크 위치(결정): 온보딩 동의 옆, 다시 동의 화면, 개설 5단계 호스트 안내, 메일 하단. 로그인 시트와 Me에는 두지 않는다.

### S10. 내 프로필 (`/me`)

- 구현 메모(JT-505)
  - 순서: 표시 이름 카드 → 사용 언어 카드 → "About you"(읽기 전용) → 링크(Verification `/me/trust`, Blocked people `/me/blocks`) → App language → 이메일 알림(JT-605) → Sign out → Delete account.
  - 표시 이름: 라벨 "Display name", 안내 "Others see only your first name. Up to 30 characters." 앞뒤 공백을 지우고 저장한다. 바뀌지 않았으면 Save 비활성(aria-disabled). 오류: "Enter a name." / "Use 30 characters or fewer." / "Line breaks and tabs can't be used." 저장되면 토스트 "Your name is saved."
  - 사용 언어: 온보딩과 같은 칩. 하나도 없으면 "Choose at least one language."와 함께 "Save languages" 비활성. 토스트 "Your languages are saved."
  - About you: Country(국기 + 이름 + 코드), Age group, Gender. 수정 컨트롤 없이 "To change these, contact support." 서버 환경변수 `SUPPORT_EMAIL`이 있으면 "Email support"(mailto, 제목 "JoinTable profile change"만, 개인정보 없음). 없으면 문구만.
  - App language: 머리글과 같은 언어 선택(스크린리더 이름 "App language"). 계정에도 저장(JT-605).
  - Sign out: 세션을 끝내고 Tables(`/`)로 간다. 실패하면 "We couldn't sign you out. Try again."
  - 상태: 로딩(카드 스켈레톤), 비로그인("Sign in to see your profile" + 로그인 시트, 로그인 후 /me), 오류(다시 시도). 저장 실패는 카드 아래 "We couldn't save this. Try again."
- 탈퇴(D-19, 02 3.18)
  - 맨 아래 보조 버튼 "Delete account"(위험 색). 시트 "Delete your account?": 지워지는 것(이름, 이메일, 국적, 연령대, 성별, 언어, SNS 계정, 인증, 알림, 차단 목록), 시작 전 모임에서 빠짐(호스트면 먼저 합류한 게스트가 승계, 없으면 취소, 늦은 취소 아님), 지난 모임·리뷰·신고는 이름 없이 남음, 같은 이메일로 다시 가입하면 새 계정.
  - 확인 체크 "I understand this can't be undone."를 켜야 "Delete my account"가 활성(이유 문구). "Keep my account"로 닫는다.
  - 성공: 같은 시트가 "Your account is deleted" + "You're signed out on this device."로 바뀌고 OK(또는 닫기)를 누르면 첫 화면을 새로 연다.
  - 실패: "We couldn't finish deleting your account. Try again."(다시 눌러도 안전). 정지된 계정: `ACCOUNT_SUSPENDED` 문구 + "Email support"(`SUPPORT_EMAIL`이 있을 때, 제목 "JoinTable account deletion").
  - 다른 사람 화면에서 탈퇴한 사람은 이름 없는 "Traveler"(국적·연령대·성별·배지 없음)로 보이고 리뷰 대상에서 빠진다.
  - 운영자 사용자 상세(S9 `/admin/users/[id]`)는 "Deleted" 상태 알약, "Deleted their account on {date}", 정지 폼 대신 "Account deleted" 안내를 보인다.
  - 운영자 신고 큐·신고 상세·모임 목록·모임 상세(호스트, 참가자 목록)는 탈퇴한 사람의 이름 옆에 "Deleted" 꼬리표를 붙인다(`PersonName`).

### S9. 관리자 (`/admin`, 운영자만)

데스크톱 우선, 표 중심 화면. 신고 큐(상태 변경, `/admin/reports`), 사용자 정지(`/admin/users`), 슬롯 강제 취소(`/admin/tables`), 제휴 매장·혜택·직원 PIN·테이블 QR 관리(`/admin/venues`, 인쇄 `/admin/venues/[id]/qr`), 숙소 등록·로비 QR(`/admin/hotels`, 인쇄 `/admin/hotels/[id]/qr`), 장소 요청 처리(`/admin/requests`: 처리할 요청을 오래된 순으로, 접수 후 12시간이 지난 요청과 승인 뒤 취소된 요청(점포에 알리기)은 아이콘과 문구로 강조. `/admin/requests/[id]`: 확인 시작, 확인된 장소 추가, 승인(장소, 서울 시각 시간대, 최대 인원), 거절(사유 6종). 운영자 첫 화면에 건수 요약, JT-805), SNS 수동 인증(`/admin/verifications`: 확인할 요청을 먼저 요청한 순으로, 요청 후 24시간이 지난 요청 강조. `/admin/verifications/[id]`: 공개 프로필 열기(새 탭), 찾을 코드, 승인("소개란에서 코드를 찾았어요" 확인 칸 필수), 거절(사유 4종). 첫 화면에 건수 요약, JT-806, D-12), 점포(`/admin/stores`: 점포 호스트 목록, 연결 안 된 점포 먼저. `/admin/stores/[id]`: 계정, 주소, 점포 링크, 제휴 장소 연결(활성이고 비어 있는 제휴 장소 선택)·해제(확인 칸 필수), JT-312b, D-21i·k), 숙소 도보 시간(`/admin/hotels/[id]`의 "Walk times": 지금 값, 양식 CSV 내려받기, 올리기 → 확인(오류 줄 또는 추가·변경·삭제) → 저장하면 그 숙소의 값이 파일 내용으로 바뀜, JT-808, D-7). 서버에서 역할 검증. 모바일 레이아웃 규칙은 적용하지 않는다.

## 4. RPC 오류 코드와 사용자 문구

기본 언어는 en이며 ko를 함께 정의하고, ja와 zh는 이후 번역한다. 키: `errors.rpc.<CODE>`. 괄호 `{}`는 변수.

| CODE | en | ko |
|---|---|---|
| AUTH_REQUIRED | Sign in to continue. | 계속하려면 로그인하세요. |
| PROFILE_INCOMPLETE | Finish your profile to join tables. | 프로필을 완성하면 참여할 수 있어요. |
| ADULT_REQUIRED | Confirm you're 19 or older to continue. | 계속하려면 만 19세 이상임을 확인해 주세요. |
| WOMEN_ONLY | This table is for women only. | 여성 전용 모임이에요. |
| WOMEN_ONLY_HOST_REQUIRED | Only women can host a women-only table. | 여성 전용 모임은 여성 호스트만 열 수 있어요. |
| NOT_AVAILABLE | This table isn't available to you. | 이 모임에는 참여할 수 없어요. |
| SLOT_FULL | This table just filled up. Try another one. | 방금 자리가 모두 찼어요. 다른 모임을 찾아보세요. |
| SLOT_CLOSED | This table has already started or closed. | 이미 시작했거나 마감된 모임이에요. |
| SLOT_NOT_FOUND | We can't find this table. | 모임을 찾을 수 없어요. |
| TIME_CONFLICT | (대화상자로 처리: 교체 확인) | (교체 확인 대화상자) |
| MULTIPLE_CONFLICTS | This overlaps with more than one of your tables. Leave one of them first. | 겹치는 모임이 둘 이상이에요. 먼저 하나를 정리해 주세요. |
| HOST_CANNOT_SWAP | You're hosting your other table, so you can't swap out of it. Cancel it first to switch. | 다른 모임의 호스트라서 교체할 수 없어요. 바꾸려면 먼저 그 모임을 취소하세요. |
| ALREADY_CHECKED_IN_ELSEWHERE | You've already checked in to a table at this time. | 같은 시간대 모임에 이미 체크인했어요. |
| ALREADY_JOINED | You're already at this table. | 이미 참여 중인 모임이에요. |
| HOST_VERIFICATION_REQUIRED | (호스트 인증 안내 화면으로 이동) | (호스트 인증 안내 화면으로 이동) |
| CATEGORY_DISABLED | This type of table isn't open yet. | 아직 열리지 않은 종류의 모임이에요. |
| VENUE_INVALID | This place doesn't match the type you chose. | 선택한 종류와 맞지 않는 장소예요. |
| VENUE_NOT_PARTNER | This type of table needs a partner place or a place we've confirmed. Request a place first. | 이 모임은 제휴 장소나 확인된 장소에서만 열 수 있어요. 먼저 장소를 요청해 주세요. |
| VENUE_BUSY | That place is full at this time. Pick another time or place. | 그 시간에는 장소가 가득 찼어요. 다른 시간이나 장소를 골라 주세요. |
| START_TOO_SOON | Start time must be at least {hours} hours from now. | 시작 시각은 지금부터 최소 {hours}시간 뒤여야 해요. |
| END_TOO_LATE | This must finish by {time}. | {time}까지 끝나도록 시간을 조정해 주세요. |
| START_TOO_FAR | You can host up to {days} days ahead. | 최대 {days}일 뒤까지 열 수 있어요. |
| VENUE_APPROVAL_REQUIRED | (장소 요청 화면으로 이동) | (장소 요청 화면으로 이동) |
| APPROVAL_OUT_OF_RANGE | This place was confirmed for {window}, up to {n} people. Adjust your table to fit. | 이 장소는 {window}에 최대 {n}명까지 확인됐어요. 모임을 이에 맞춰 주세요. |
| APPROVAL_OUT_OF_RANGE (점포 상시 허용, 시간대 없음) | This place takes groups of up to {n} people. Adjust your table to fit. | 이 장소는 최대 {n}명까지 받을 수 있어요. 모임을 이에 맞춰 주세요. |
| NON_PARTNER_NOT_ALLOWED | This type of table needs a partner place for now. | 이 종류의 모임은 지금은 제휴 장소에서만 열 수 있어요. |
| REQUEST_TOO_SOON | Place requests need at least {hours} hours' notice. | 장소 요청은 최소 {hours}시간 전까지 해야 해요. |
| TOO_MANY_REQUESTS | You already have 2 open requests. Finish or cancel one first. | 진행 중인 요청이 2건 있어요. 하나를 마무리하거나 취소해 주세요. |
| INVALID_INPUT | Please check the highlighted fields. | 표시된 항목을 확인해 주세요. |
| REQUEST_NOT_FOUND | We can't find this request. | 요청을 찾을 수 없어요. |
| REQUEST_NOT_CANCELLABLE | This request can't be cancelled anymore. | 이 요청은 더 이상 취소할 수 없어요. |
| CHECKIN_METHOD_MISMATCH | This table checks in with the venue's QR code. | 이 모임은 매장 QR 코드로 체크인해요. |
| NOT_JOINED | You're not part of this table. | 참여 중인 모임이 아니에요. |
| NOT_JOINED_OR_STARTED | You can't change sharing for this table now. | 지금은 이 모임의 공개 설정을 바꿀 수 없어요. |
| SLOT_NOT_CONFIRMED | Check-in opens once the table is confirmed. | 모임이 확정되면 체크인할 수 있어요. |
| OUT_OF_WINDOW | Check-in opens 30 minutes before the start and closes when the table ends. | 체크인은 시작 30분 전부터 종료 시각까지 가능해요. |
| ALREADY_CHECKED_IN | You're already checked in. | 이미 체크인했어요. |
| INVALID_CODE | That code isn't valid or has expired. Ask your host for a new one. | 코드가 올바르지 않거나 만료됐어요. 호스트에게 새 코드를 요청하세요. |
| HOST_ONLY | Only the host can do this. | 호스트만 할 수 있어요. |
| CONSENT_REQUIRED | Please accept to continue. | 계속하려면 동의가 필요해요. |
| TERMS_UPDATED | We updated our Terms and Privacy Policy. Please review and accept them to continue. | 이용약관과 개인정보 처리방침이 바뀌었어요. 확인하고 동의하면 계속할 수 있어요. |
| ACCOUNT_SUSPENDED | Your account is suspended, so it can't be deleted here. Contact support to delete it. | 정지된 계정이라 여기서 탈퇴할 수 없어요. 탈퇴하려면 고객지원에 문의하세요. |
| ACCOUNT_DELETED | This person deleted their account, so they can't be suspended. Refresh to see the latest. | 탈퇴한 계정이라 정지할 수 없어요. 새로고침해서 최신 상태를 확인하세요. |
| ALREADY_ONBOARDED | Your profile is already set up. | 이미 프로필 설정을 마쳤어요. |
| UNSUPPORTED_PLATFORM | We don't support that platform yet. | 아직 지원하지 않는 플랫폼이에요. |
| INVALID_HANDLE | Use letters, numbers, dots, underscores or hyphens (up to 64). | 영문, 숫자, 점, 밑줄, 하이픈만 쓸 수 있어요(최대 64자). |
| NO_SOCIAL_LINK | Add a social account first. | 먼저 SNS 계정을 추가해 주세요. |
| ALREADY_REDEEMED_OR_INVALID | This benefit was already used or isn't valid. | 이미 사용했거나 유효하지 않은 혜택이에요. |
| RATE_LIMITED (앱 계층) | Too many attempts. Wait a minute and try again. | 시도가 너무 많아요. 잠시 후 다시 시도해 주세요. |
| REVIEW_CLOSED | Ratings for this table are closed. You can rate people for 7 days after it ends. | 이 테이블의 평가 기간이 끝났어요. 모임이 끝난 뒤 7일 동안 평가할 수 있어요. |
| ALREADY_REVIEWED | You've already rated someone here. Refresh to see who's left. | 이미 평가한 사람이 있어요. 새로고침하면 남은 사람을 볼 수 있어요. |
| INVALID_QR (앱 계층) | We can't read this as a table QR code. Scan the code on your table. | 테이블 QR 코드로 읽을 수 없어요. 테이블에 있는 코드를 스캔해 주세요. |
| VENUE_MISMATCH (앱 계층) | This QR code is for a different place. Scan the code at {venue}. | 다른 장소의 QR 코드예요. {venue}의 코드를 스캔해 주세요. |
| USE_HOST_CODE (앱 계층) | This table checks in with a code from your host. | 이 테이블은 호스트가 보여 주는 코드로 체크인해요. |
| (기본값) | Something went wrong. Try again in a moment. | 문제가 생겼어요. 잠시 후 다시 시도해 주세요. |

## 5. 핵심 마이크로카피

| 위치 | en |
|---|---|
| 피드 CTA | Host a table |
| 참여 성공 토스트 | Joined this table |
| 교체 성공 토스트 | Swapped to this table |
| 취소 성공 토스트 | You left this table |
| 개설 성공 토스트 | Table created |
| 확정 알림 | Your table is confirmed |
| 인증 배지 설명 | We confirmed this person owns the account. It doesn't guarantee safety. |
| SNS 공개 토글 | Share my social accounts with this table |
| SNS 공개 설명 | Only people who also share can see yours. Turn off anytime. |
| 결제 안내 | Pay for your own meal. JoinTable doesn't handle payments. |
| 요청 보내기 | Send request |
| 요청 안내 | We contact the place for you. We only share the group size, the time and your first name. |
| 비제휴 장소 안내(상세) | Not a partner place, but we checked with them. You pay the venue directly. |
| 방문 인증 안내(코드 체크인) | Your visit counts once {n} people have checked in. |

## 6. 구현 체크리스트 (화면 단위)

- [ ] 다섯 상태(로딩, 정상, 빈 상태, 오류, 비로그인)가 모두 구현되고 문구가 i18n 키로 존재한다
- [ ] 쓰기 동작은 RPC만 호출하고, 반환 `code`를 4절 표로 매핑한다
- [ ] 타인 정보는 `slot_roster`와 `get_slot_social_links`로만 읽는다
- [ ] 버튼 비활성에는 사유 문구가 있다(이유 없는 비활성 금지)
- [ ] 키보드·스크린리더 동작, 터치 영역 44px, 200% 확대 확인
- [ ] en과 ko 문구가 함께 추가되었다
