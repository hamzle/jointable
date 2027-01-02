# 02. RPC 계약서

> 기준: `jointable_v2_2_schema.sql`. 이 문서와 SQL이 다르면 **SQL이 사실**이다.
> 상태 전이와 규칙은 `01-domain-rules.md`, 권한은 `03-permissions.md`, 사용자 문구는 `04-screens.md` 4절.

## 1. 호출 규칙

### 1.1 호출 방식

```ts
const { data, error } = await supabase.rpc('join_slot', {
  p_slot_id: slotId,
  p_swap: false,
  p_share_social: false,
});
```

- 인자 이름은 SQL 그대로 `p_` 접두사를 쓴다. 생략 가능한 인자는 아래 표의 기본값을 따른다.
- 앱 코드는 `supabase.rpc`를 직접 부르지 않고 `src/lib/rpc/`의 래퍼(`user.ts`, 서버 전용은 `server.ts`)를 쓴다. 래퍼는 `{ ok: true, data }` 또는 `{ ok: false, kind: 'business' | 'unknown_code' | 'system' }`를 돌려주고, 사용자 문구는 `rpcErrorMessage()`가 정한다.
- **업무 오류와 시스템 오류를 구분한다.**
  - **업무 오류:** `error`는 `null`이고 `data`가 `{ ok: false, code: '...' }`. 4절의 코드를 사용자 문구로 매핑한다.
  - **시스템 오류:** `error`가 채워진다(권한 없음, 잘못된 UUID, CHECK/NOT NULL 위반, 서버 장애 등). 사용자에게는 기본 오류 문구를 보여주고 상세는 서버 로그에만 남긴다. DB 에러 문구를 그대로 노출하지 않는다. 로그는 `src/lib/log`로 RPC 이름·사유·코드(SQLSTATE 등)만 남긴다(JT-906, `docs/08-logging.md`).
- 모든 쓰기 RPC는 한 트랜잭션이다. 업무 오류로 `RETURN`해도 그 이전에 실행된 쓰기는 커밋된다. 단, 내부 `BEGIN … EXCEPTION` 블록 안의 쓰기는 오류 시 함께 롤백된다.

### 1.2 응답 타입

```ts
export type RpcOk<T extends object = {}> = { ok: true } & T;
export type RpcErr<C extends string = RpcErrorCode> = { ok: false; code: C } & Record<string, unknown>;
export type RpcResult<T extends object = {}, C extends string = RpcErrorCode> = RpcOk<T> | RpcErr<C>;
```

- 앱은 `lib/rpc/`의 타입 래퍼를 통해서만 RPC를 호출한다. `data`를 `RpcResult`로 **Zod 검증**한 뒤 사용한다.
- 알 수 없는 `code`가 오면 기본 오류 문구로 처리한다(문서가 SQL보다 늦게 갱신될 수 있다).

### 1.3 호출 주체 표기

| 표기 | 의미 |
|---|---|
| 사용자 | 로그인한 사용자의 JWT로 호출 (`auth.uid()` 사용) |
| 서버 전용 | service role로만 호출 가능. `authenticated`·`anon`에서 EXECUTE 권한이 회수되어 있다 |
| 내부 | 다른 함수·트리거·크론이 호출. 클라이언트에서 호출하지 않는다 |

### 1.4 멱등성과 중복 호출

| RPC | 같은 요청을 다시 보내면 |
|---|---|
| `join_slot` | `ALREADY_JOINED` (교체 중이었다면 롤백되어 기존 일정 유지) |
| `leave_slot` | `NOT_JOINED` |
| `complete_onboarding` | `ALREADY_ONBOARDED` |
| `perform_check_in` | `ALREADY_CHECKED_IN` |
| `redeem_benefit` | `ALREADY_REDEEMED_OR_INVALID` |
| `create_slot` | **새 모임이 만들어지지 않는다.** 같은 호스트의 시간이 겹쳐 `TIME_CONFLICT`. 비제휴 장소는 승인 요청을 이미 썼으므로 `VENUE_APPROVAL_REQUIRED`. 버튼 중복 탭은 앱에서도 막는다 |
| `request_venue_slot` | **새 요청이 만들어진다**(처리 중 요청이 2건이면 `TOO_MANY_REQUESTS`). 버튼 중복 탭은 앱에서 막는다 |
| `cancel_venue_request` | `REQUEST_NOT_CANCELLABLE` |
| `resolve_venue_request` | `REQUEST_NOT_OPEN` |
| `upsert_social_link`, `set_social_sharing`, `remove_social_link` | 같은 결과(멱등) |

### 1.5 값 검증 책임

일부 값 오류는 업무 코드가 아니라 **DB 예외(시스템 오류)**로 나온다. 클라이언트(Zod)가 미리 막는다.

| 대상 | 제약 | 위반 시 |
|---|---|---|
| `create_slot` 인원 | `min ≥ 2`, `max ≥ min`, `max ≤ 12` | CHECK 위반 예외 |
| `create_slot` 필수값 | `title`, `p_start`는 NULL 불가 | NOT NULL 위반 예외 |
| `complete_onboarding` | `age_group ∈ {20s,30s,40s,50s+}`, `gender ∈ {female,male,nonbinary,undisclosed}`, `nationality`는 대문자 2자리 ISO 코드 | CHECK/길이 위반 예외 |
| `upsert_social_link` | 플랫폼·ID 형식은 업무 코드(`UNSUPPORTED_PLATFORM`, `INVALID_HANDLE`)로 반환 | |
| `request_venue_slot` | 장소 이름 1~120자, 주소 300자, 링크 500자, 메모 500자, 인원 2~12 | 업무 코드 `INVALID_INPUT` |

## 2. 사용자 RPC

### 2.1 `complete_onboarding`

최초 1회 프로필을 완성한다.

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_nationality` | text | ✓ | ISO 3166-1 alpha-2, 서버가 대문자로 변환. 영국은 `GB` |
| `p_age_group` | text | ✓ | `20s` `30s` `40s` `50s+` |
| `p_gender` | text | ✓ | `female` `male` `nonbinary` `undisclosed` |
| `p_languages` | text[] | | 없으면 빈 배열 |
| `p_adult_confirmed` | boolean | ✓ | 만 19세 이상 확인 |
| `p_accept_terms` | boolean | ✓ | |
| `p_accept_privacy` | boolean | ✓ | |
| `p_display_name` | text | | 표시 이름. 앞뒤 공백 제거 후 1~30자, 제어 문자 금지. 없으면(NULL) 가입 때 이름을 그대로 둔다(이전 화면 호환. 앱은 항상 보낸다) |

**검사 순서:** 로그인 → 세 동의 모두 `true` → 이름 규칙 → 아직 온보딩 전.
**성공:** `{ ok: true }`. 부작용: 프로필 필드 저장, `adult_confirmed_at`·`terms_accepted_at`·`privacy_accepted_at`=now, `legal_version`=`legal_version()`(현재 약관 버전), `is_onboarded=true`.

| code | 조건 |
|---|---|
| `AUTH_REQUIRED` | 로그인 안 됨 |
| `CONSENT_REQUIRED` | 세 동의 중 하나라도 `false` |
| `INVALID_INPUT` | 표시 이름이 규칙에 맞지 않음(빈 값, 30자 초과, 줄바꿈 등) |
| `ALREADY_ONBOARDED` | 이미 온보딩 완료 |

### 2.1a `accept_legal` (약관 다시 동의)

바뀐 이용약관·개인정보 처리방침에 다시 동의한다(온보딩을 마친 사용자). 약관과 처리방침은 같은 버전 번호(`legal_version()`, 지금 `2026-12-draft`)로 함께 바뀐다. `users.legal_version`이 현재 버전과 다르면(기록 없음 포함) `create_slot` `join_slot` `request_venue_slot`이 `TERMS_UPDATED`를 돌려준다. 다른 RPC는 막지 않는다.

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_accept_terms` | boolean | ✓ | |
| `p_accept_privacy` | boolean | ✓ | |

**검사 순서:** `AUTH_REQUIRED` → `PROFILE_INCOMPLETE`(온보딩 전) → `CONSENT_REQUIRED`(둘 중 하나라도 `false`·NULL).
**성공:** `{ ok: true, version }`. 부작용: `legal_version`=현재 버전, `terms_accepted_at`·`privacy_accepted_at`=now. 이미 현재 버전이어도 ok(시각만 갱신). 실행: `authenticated`만.

**버전을 올리는 방법:** 새 마이그레이션에서 `legal_version()`의 값을 바꾸고, 앱의 `LEGAL_VERSION`(`src/lib/legal/version.ts`)과 문구(`messages` `legal.*`, 절 목록은 `src/lib/legal/documents.ts`)를 같이 바꾼다. Vitest `tests/legal.test.ts`가 마지막 마이그레이션의 값과 앱 값이 같은지 확인한다. 배포 후 이전 버전에 동의한 사용자는 다음 합류·개설·장소 요청 전에 다시 동의한다.

### 2.2 `create_slot`

모임을 개설하고 호스트로 참가한다.

| 인자 | 타입 | 필수 | 기본 | 설명 |
|---|---|---|---|---|
| `p_category` | text | ✓ | | `activity_categories.code`, `enabled`여야 함 |
| `p_venue_id` | uuid | ✓ | | 활성 장소 |
| `p_title` | text | ✓ | | |
| `p_description` | text | | | |
| `p_start` | timestamptz | ✓ | | 시작 시각 |
| `p_duration_min` | int | | 카테고리 기본값 | NULL이면 `default_duration_min` |
| `p_min` | int | | 카테고리 기본값 | 성사 최소 인원 |
| `p_max` | int | | 카테고리 기본값 | 최대 정원 |
| `p_women_only` | boolean | ✓ | | |
| `p_similar_age` | boolean | ✓ | | 또래 선호 |
| `p_main_language` | text | | | `EN` `KO` `JA` `ZH` 등 |
| `p_meeting_point_text` | text | | NULL | 투어·공연 집결지 설명 |
| `p_details` | jsonb | | `{}` | 카테고리별 확장 필드 |
| `p_share_social` | boolean | | false | 호스트는 항상 공개라 값과 관계없이 true로 저장된다(D-21, JT-311). 앱은 true로 보낸다 |

**검사 순서 (위에서부터 처음 걸리는 코드가 반환됨)**

1. `AUTH_REQUIRED`
2. `PROFILE_INCOMPLETE` — 사용자 행 없음, 온보딩 미완료, 정지(JT-803 운영자 정지)
2a. `TERMS_UPDATED` — 동의한 약관 버전이 현재와 다름(2.1a)
3. `CATEGORY_DISABLED` — 카테고리가 없거나 `enabled=false`
4. `ADULT_REQUIRED` — `min_age ≥ 19`인데 성인 확인 없음
5. `HOST_VERIFICATION_REQUIRED` — `host_trust_required`인데 SNS 연결(미인증 포함), 본인 인증, 점포 호스트(`store_hosts`)가 모두 없음(`can_host`, D-21·JT-310·312). 장소 직접 입력 개설은 2.2a
6. `VENUE_INVALID` — 장소가 없거나 비활성이거나 `verification_status`가 `approved`가 아니거나 `allowed_venue_types`에 없음, 또는 점포 장소(`source='store'`)인데 호스트가 그 점포 계정이 아님(D-21b, JT-312), 또는 직접 입력 장소(`source='user_added'`)인데 호스트가 그 장소를 만든 사람이 아니거나 그 장소에 이미 모임이 있음(1회용, JT-313)
7. `VENUE_NOT_PARTNER` — 카테고리가 제휴 장소를 요구(`requires_partner_venue`)하는데 비제휴 장소이고, 카테고리의 `allow_non_partner_venue`가 꺼져 있음
8. `WOMEN_ONLY_HOST_REQUIRED` — Women Only인데 호스트가 `female`이 아님
9. `START_TOO_SOON` (+`min_lead_hours`) — `p_start < now + min_lead_hours`. 기본 3시간이며, 비제휴 흐름은 `non_partner_rules.min_lead_hours`(예: 6시간) 이상
10. `START_TOO_FAR` (+`max_lead_hours`) — `p_start > now + max_lead_hours` (카테고리에 상한이 있을 때)
11. `START_TOO_SOON` — 자동 취소 시각(`start − confirm_hours_before`)이 지금부터 1시간 안
12. `END_TOO_LATE` — 종료 시각(Asia/Seoul)이 `rules.latest_end_local` 초과
13. (비제휴 흐름만) `VENUE_APPROVAL_REQUIRED` — 호스트의 미사용 승인 요청도 점포의 상시 허용(`standing_approval`)도 없음 / `APPROVAL_OUT_OF_RANGE` — 승인된 시간대 또는 최대 인원(또는 점포의 `max_party_size`)을 벗어남
14. `VENUE_BUSY` — 겹치는 활성 슬롯 수가 상한 이상. **비제휴 장소의 상한은 1**
15. `TIME_CONFLICT` — 호스트 본인의 활성 일정과 겹침(참가 행 INSERT 시 제약 위반, 슬롯 INSERT·승인 사용 기록도 롤백)

**비제휴 흐름**이란 `requires_partner_venue`인 카테고리에서 제휴가 아닌 장소를 쓰는 경우이며, 현재는 `dining_meal`만 허용된다. **자기 점포(`source='store'`)는 비제휴 흐름이 아니다**(D-21b, JT-312): 승인 없이 열고, 시간 규칙은 `rules`(제휴 값), 체크인은 `host_code`, 혜택 없음(장소 혜택이 없다), 동시 모임 1개. **직접 입력 장소(`source='user_added'`, 2.2a)도 같다**(D-21c, JT-313).

**성공:** `{ ok: true, slot_id: uuid }`
**부작용**
- `slots` 생성: `cancel_deadline = start − 2h`, `confirm_deadline = start − confirm_hours_before`(제휴 기본 1시간, 비제휴 3시간), **`checkin_method` 확정**(제휴 장소이고 카테고리가 `venue_qr`면 `venue_qr`, 그 외 `host_code`), `venue_source` 스냅샷, `approval_id`, 카테고리가 `requires_ticket`이면 `ticket_policy='each_buys_own'`
- 승인 요청을 사용한 경우 `venue_requests.used_slot_id` 기록(1회용)
- 호스트 참가 행(`role='host'`, `status='joined'`, `share_social=true`), 상태 재계산(`min ≥ 2`이므로 개설 직후는 항상 `open`)

### 2.2a `create_free_venue_slot` (JT-313, D-21c·d)

개인 호스트가 목록에 없는 장소의 이름·지역·주소를 직접 입력해 모임을 연다. `authenticated`만 실행한다(03 4.2).

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_category` | text | ✓ | `activity_categories.allow_free_venue`가 켜진 카테고리(현재 `dining_meal`, `dining_drink`) |
| `p_place_name` | text | ✓ | 앞뒤 공백 제거 후 1~80자 |
| `p_place_address` | text | ✓ | 앞뒤 공백 제거 후 1~200자. `user_added_places`에만 저장한다(`venues.address`는 빈 값) |
| `p_area_code` | text | ✓ | 켜진 `areas.code` |
| 나머지 | | | `create_slot`(2.2)의 `p_title`부터 `p_share_social`까지와 같다 |

**검사 순서:** `TERMS_UPDATED`(2.1a) → `AUTH_REQUIRED` → `PROFILE_INCOMPLETE` → `CATEGORY_DISABLED` → `FREE_VENUE_NOT_ALLOWED`(카테고리의 `allow_free_venue`가 꺼짐) → `INVALID_INPUT`(장소 이름·주소 길이, 지역) → 그다음은 `create_slot`의 4번부터(`ADULT_REQUIRED`, `HOST_VERIFICATION_REQUIRED`, 시간 규칙 …).
**성공:** `{ ok: true, slot_id }`. 한 트랜잭션에서 그 모임 하나를 위한 장소 행(`venues.source='user_added'`, `owner_user_id`=호스트, `verification_status='approved'`, 좌표 없음, `max_concurrent_slots=1`, 유형은 카테고리의 첫 허용 유형)과 주소 행(`user_added_places`)을 만들고 `create_slot_core`로 연다. 실패하면 만든 장소 행을 지운다. 장소는 1회용이라 다시 쓸 수 없다(2.2의 6번). 시간 규칙은 제휴 값(`rules`), 승인 없음, 체크인은 `host_code`, 혜택 없음.

### 2.2b `get_slot_place_address` (JT-313)

`get_slot_place_address(p_slot_id) → text`. 직접 입력 장소의 주소. 비로그인, 직접 입력 장소가 아닌 모임, 그 모임을 볼 수 없는 사용자(`slots_read` 범위), Women Only 모임의 비참가 비여성, 차단 관계(방향 무관)면 `NULL`. 호스트는 항상 본다. 앱은 주소를 구글 지도 검색 링크(`https://www.google.com/maps/search/?api=1&query=<주소>`)로만 연다(JT-313 결정). 장소 이름과 지역은 `venues`로 누구나 읽는다.

### 2.3 `join_slot`

| 인자 | 타입 | 필수 | 기본 | 설명 |
|---|---|---|---|---|
| `p_slot_id` | uuid | ✓ | | |
| `p_swap` | boolean | | false | 겹치는 일정이 정확히 1개일 때 교체 허용 |
| `p_share_social` | boolean | | false | 이 모임에서 내 SNS 공개 |

**검사 순서**

1. `AUTH_REQUIRED`
2. `PROFILE_INCOMPLETE`
2a. `TERMS_UPDATED` — 동의한 약관 버전이 현재와 다름(2.1a)
3. `SLOT_NOT_FOUND`
4. `SLOT_CLOSED` — `cancelled`/`completed`이거나 시작 시각 경과
5. `ADULT_REQUIRED` — 카테고리 `min_age ≥ 19`인데 성인 확인 없음
6. `WOMEN_ONLY` — Women Only인데 `female`이 아님
7. `NOT_AVAILABLE` — 활성 참가자 중 차단 관계가 있음(사유 비노출)
8. `SLOT_FULL` — 활성 참가 수 ≥ `max`
9. 겹치는 일정 검사
   - 없음 → 다음 단계
   - 있고 `p_swap=false` → `TIME_CONFLICT` (+`conflict_slot_id`, `conflict_late_cancel`: 겹치는 일정의 `cancel_deadline`이 지나 교체하면 늦은 취소가 되는지)
   - 있고 `p_swap=true`: 2개 이상이면 `MULTIPLE_CONFLICTS`, 호스트 일정이면 `HOST_CANNOT_SWAP`, 체크인한 일정이면 `ALREADY_CHECKED_IN_ELSEWHERE`
10. 참가 INSERT/복구 — 제약 위반이면 `TIME_CONFLICT`(경쟁 상태), 이미 참여 중이면 `ALREADY_JOINED`. 교체였다면 기존 일정 취소도 롤백된다

**성공:** `{ ok: true, slot_id: uuid, swapped: boolean, swap_late_cancel: boolean }`
**부작용:** 참가 행 생성 또는 `cancelled → joined` 복구(`role='guest'`, `late_cancel=false`, `share_social` 갱신). 교체 시 기존 참가 `cancelled`. 그 모임의 `cancel_deadline`이 지났으면 나가기와 같이 늦은 취소(`late_cancel=true`, 매너 점수 −`late_cancel_penalty()`, D-9 G7)이고 `swap_late_cancel=true`. 합류가 실패하면 차감도 롤백된다. 두 슬롯 모두 상태 재계산(확정/확정 해제 알림 포함). 대상 슬롯 행은 `FOR UPDATE`로 잠긴다.

**UI 흐름:** `TIME_CONFLICT` → 교체 확인 대화상자(마감이 지났으면 늦은 취소 경고) → 확인 시 같은 인자로 `p_swap=true` 재호출.

### 2.4 `leave_slot`

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_slot_id` | uuid | ✓ | |

**검사 순서:** `AUTH_REQUIRED` → `SLOT_NOT_FOUND` → `NOT_JOINED`(상태가 `joined`가 아님. **체크인한 뒤에는 취소할 수 없다**).
**성공 응답은 두 가지다.**

| 응답 | 의미 |
|---|---|
| `{ ok: true, late_cancel: boolean }` | 정상 취소. `late_cancel=true`면 마감(`cancel_deadline`) 이후 취소 |
| `{ ok: true, slot_cancelled: true }` | 호스트가 혼자 남아 떠나서 슬롯이 취소됨 |

**부작용:** 참가 `cancelled`, 늦은 취소면 매너 점수 −0.5(`late_cancel_penalty()`, D-20). 시작 후에도 체크인 전이면 나갈 수 있고 늦은 취소다(D-9 G8). 호스트가 떠나고 다른 게스트(`joined`·`checked_in`, D-9 G21)가 있으면 가장 먼저 합류한 게스트가 호스트가 되고 `host_promoted` 알림(`promote_next_host`). 상태 재계산(확정 해제 알림 포함).

### 2.5 `upsert_social_link`

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_platform` | text | ✓ | `instagram` `facebook` `x` `threads` `tiktok` `line` `kakaotalk` `wechat` |
| `p_handle` | text | ✓ | 앞의 `@`는 제거. `^[A-Za-z0-9._-]{1,64}$` |
| `p_consent` | boolean | ✓ | 수집·공개 범위 동의 |

**검사 순서:** `AUTH_REQUIRED` → `CONSENT_REQUIRED` → `UNSUPPORTED_PLATFORM` → `INVALID_HANDLE`.
**성공:** `{ ok: true }`. 같은 플랫폼이 이미 있으면 갱신하며, **계정 ID가 바뀌면 인증이 `unverified`로 초기화**되고 그 계정의 열린 수동 인증 요청(2.15)은 `cancelled`가 된다(JT-502). URL은 저장하지 않으며 앱이 플랫폼별로 만든다.

### 2.6 `remove_social_link`

| 인자 | 타입 | 필수 |
|---|---|---|
| `p_platform` | text | ✓ |

**검사:** `AUTH_REQUIRED`. 대상이 없어도 `{ ok: true }`.
**부작용:** 연결이 하나도 남지 않으면 사용자의 **모든** 게스트 참가 행에서 `share_social=false`(호스트 행은 트리거가 true로 둔다, JT-311).

### 2.7 `set_social_sharing`

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_slot_id` | uuid | ✓ | |
| `p_share` | boolean | ✓ | |

**검사 순서:** `AUTH_REQUIRED` → `NO_SOCIAL_LINK`(`p_share=true`인데 연결이 없음) → `NOT_JOINED_OR_STARTED`(활성 참가가 아니거나, 공개를 켜는데 이미 시작함).
**성공:** `{ ok: true }`. 공개 **해제는 시작 후에도** 가능하다.

### 2.8 `get_slot_social_links`

모임에서 열람 가능한 SNS 계정을 반환한다. **업무 오류 코드는 없고, 조건에 맞지 않으면 빈 배열**이다.

| 인자 | 타입 | 필수 |
|---|---|---|
| `p_slot_id` | uuid | ✓ |

**반환 행:** `out_user_id`, `out_role`(`host`/`guest`), `out_platform`, `out_handle`, `out_verification`.
**열람 규칙**

1. 비로그인이면 빈 배열. 본인 계정은 포함하지 않는다.
2. 차단 관계(방향 무관)는 제외한다.
3. 호스트 계정은 토글 없이 로그인 사용자 누구나(합류 전 포함) 볼 수 있다(D-21, JT-311, 마이그레이션 `20270112000000`).
4. 게스트 계정은 그 게스트가 이 모임에서 공개(`share_social`)를 켰고, **나도 참가 중이며 공개를 켠 경우에만** 볼 수 있다(상호 공개). 호스트는 항상 공개로 센다.
5. (번호 유지) 호스트에게 `set_social_sharing(false)`를 불러도 `ok`이고 호스트 행은 공개로 남는다(트리거).
6. Women Only 슬롯은 참가하지 않은 비여성에게 빈 배열.

앱은 `out_platform`과 `out_handle`로 링크 URL을 생성하고 새 창으로 연다.

### 2.8a `list_my_blocks` (JT-603)

내가 차단한 사람 목록(Me의 차단 목록). **업무 오류 코드는 없고**, 인자도 없다. `anon`은 실행할 수 없다.

**반환 행:** `out_user_id`, `out_first_name`(`display_name`의 첫 단어, 없으면 `null`. `slot_roster`와 같은 규칙으로 성은 내보내지 않는다), `out_blocked_at`. 최근 차단 순.
**열람 규칙:** 내가 `blocker_id`인 행만. 나를 차단한 사람은 보이지 않는다(차단 사실을 상대에게 노출하지 않는다).
`users`는 직접 조회하지 않고, `slot_roster`는 활성 참가자만 보여서 상대가 모임을 나가면 이름을 읽을 수 없기 때문에 둔 읽기 함수다(SECURITY DEFINER).

### 2.9 `issue_checkin_code` (호스트)

| 인자 | 타입 | 필수 |
|---|---|---|
| `p_slot_id` | uuid | ✓ |

**검사 순서:** `HOST_ONLY`(슬롯이 없거나 호출자가 호스트가 아님, 로그인 안 한 경우 포함) → `CHECKIN_METHOD_MISMATCH`(슬롯이 `host_code` 방식이 아님) → `OUT_OF_WINDOW`(체크인 창 밖).
**성공:** `{ ok: true, code: "012345", host_checked_in: boolean }` (6자리 숫자 문자열, 10분 유효, 재발급하면 이전 코드는 무효).
**부작용(JT-404b):** 발급과 같은 트랜잭션에서 `perform_check_in(호스트, 슬롯)`을 부른다. 확정 전·이미 체크인 등으로 체크인되지 않아도 발급은 성공하며, `host_checked_in`은 발급 뒤 호스트가 `checked_in`인지다. 방문 인증·혜택은 `perform_check_in` 규칙(3.1, BR-22)을 따른다.
UI는 슬롯이 확정된 경우에만 버튼을 보여준다(`01-domain-rules.md` G9).

### 2.10 `check_in_with_code` (참가자)

| 인자 | 타입 | 필수 |
|---|---|---|
| `p_slot_id` | uuid | ✓ |
| `p_code` | text | ✓ |

**검사 순서:** `AUTH_REQUIRED` → `CHECKIN_METHOD_MISMATCH`(슬롯이 `host_code` 방식이 아님) → `INVALID_CODE`(코드 불일치·만료·미발급) → `perform_check_in`의 검사(3.1 참조).
**성공:** `{ ok: true, checked_in_count: number }`.
**주의:** DB에 시도 횟수 제한이 없다. **서버 계층에서 사용자·슬롯별 rate limit을 반드시 둔다.**
**구현(JT-405):** Server Action `checkInWithCodeAction` → `src/lib/check-in/code-flow.ts`. 순서: 세션 → 형식(6자리 숫자가 아니면 `INVALID_CODE`, 시도로 세지 않음) → rate limit(`checkin:code:<user>:<slot>` 1분 5회, 3.7. 넘으면 RPC를 부르지 않고 `RATE_LIMITED`, 저장소 오류면 거부) → `check_in_with_code`(사용자 세션). `ALREADY_CHECKED_IN`은 성공으로 처리한다.

### 2.11 `request_venue_slot`

제휴 장소가 필요한 모임에서 **비제휴 장소**를 쓰고 싶을 때 운영자 확인을 요청한다. 승인되면 호스트는 승인된 장소로 `create_slot`을 호출한다.

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_category` | text | ✓ | `allow_non_partner_venue`가 켜진 카테고리(현재 `dining_meal`) |
| `p_place_name` | text | ✓ | 1~120자 |
| `p_place_address` | text | | 최대 300자 |
| `p_place_link` | text | | 지도 링크 등, 최대 500자(운영자가 장소를 식별하는 용도) |
| `p_desired_start` | timestamptz | ✓ | 희망 시작 시각 |
| `p_party_size` | int | ✓ | 2~12 |
| `p_note` | text | | 최대 500자. **개인정보를 쓰지 않도록 안내한다** |

**검사 순서:** `AUTH_REQUIRED` → `PROFILE_INCOMPLETE` → `TERMS_UPDATED`(2.1a) → `CATEGORY_DISABLED` → `NON_PARTNER_NOT_ALLOWED` → `ADULT_REQUIRED` → `HOST_VERIFICATION_REQUIRED` → `INVALID_INPUT` → `REQUEST_TOO_SOON`(+`min_lead_hours`, 기본 24시간) → `START_TOO_FAR`(+`max_lead_hours`) → `TOO_MANY_REQUESTS`(처리 중이거나 미사용 승인인 요청이 2건 이상).
**성공:** `{ ok: true, request_id: uuid }`. 상태는 `new`.
점포에는 인원, 시간, 호스트의 first name만 전달한다(운영 절차 기준, DB 규칙 아님).
화면(JT-701)은 Server Action(`src/lib/venue-request/`)이 사용자 세션으로 부른다. 입력은 위 길이·범위와 같은 Zod 스키마로 먼저 막고, 주소 칸이 `http(s)://`로 시작하면 `p_place_link`, 아니면 `p_place_address`로 보낸다(빈 값은 NULL). 화면의 시각 목록은 `non_partner_rules.request_lead_hours`를 읽어 미리 거르지만 최종 판단은 이 RPC다.

### 2.12 `cancel_venue_request`

| 인자 | 타입 | 필수 |
|---|---|---|
| `p_request_id` | uuid | ✓ |

**검사 순서:** `AUTH_REQUIRED` → `REQUEST_NOT_FOUND`(없거나 내 요청이 아님) → `REQUEST_NOT_CANCELLABLE`(이미 사용·종료·취소됨).
**성공:** `{ ok: true }`. `new`/`contacting`/미사용 `approved` 요청이 `cancelled`가 된다. **이미 승인된 요청을 취소하면 운영자가 점포에 알려야 한다**(G14).

### 2.13 `submit_review` (JT-604)

한 모임에서 함께한 사람들을 한 번에 평가한다(01 BR-24). 별점을 주지 않은 사람은 목록에서 빼면 건너뛴 것이고, 기한 안에 나중에 따로 보낼 수 있다.

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_slot_id` | uuid | ✓ | |
| `p_reviews` | jsonb | ✓ | `[{ "reviewee_id": uuid, "rating": 1~5, "tags": text[] }]`. 태그는 `friendly` `on_time` `good_conversation` `respectful` `helpful_with_language` `late` `rude` `unresponsive`, 생략 가능, 중복은 하나로 |

**검사 순서:** `AUTH_REQUIRED` → `SLOT_NOT_FOUND` → `NOT_JOINED`(내가 이 모임에 체크인하지 않음, 노쇼 포함) → `REVIEW_CLOSED`(모임이 취소됨, 아직 종료 전, 종료 후 7일 지남) → `INVALID_INPUT`(빈 목록, 형식, 별점 범위, 모르는 태그, 같은 사람 두 번, 나 자신, 체크인하지 않은 대상) → `ALREADY_REVIEWED`(목록 중 이미 평가한 사람이 있음, 동시 제출 포함).
**성공:** `{ ok: true, count }`. 부작용: `reviews` 행 추가, 받은 사람마다 매너 점수 가감(`review_manner_delta`, 0.0~99.9). 검사에 실패하면 아무것도 저장하지 않는다.

### 2.14 `list_my_review_targets` (JT-604)

내가 아직 평가하지 않은 사람(내 일정의 "Rate people"). **업무 오류 코드는 없고**, 인자도 없다. `anon`은 실행할 수 없다.

**반환 행:** `out_slot_id`, `out_user_id`, `out_first_name`(성 비노출, 없으면 `null`), `out_role`(`host`/`guest`). 최근 끝난 모임 순, 모임 안에서는 호스트 먼저.
**대상:** 내가 체크인한, 취소되지 않은 모임 중 종료 후 7일 안인 것에서 체크인한 다른 참가자 가운데 아직 평가하지 않은 사람. 탈퇴한 사람은 뺀다(3.18).

### 2.15 `request_social_verification` / `submit_social_verification` (JT-502, D-12)

SNS 수동 인증. 앱이 일회용 코드를 주고, 사용자는 그 계정의 소개란(bio)에 코드를 적은 뒤 확인을 요청한다. 운영자가 공개 프로필에서 코드를 직접 확인한다(3.16). **제출물은 코드뿐이며 캡처나 파일을 받지 않는다.** 마이그레이션 `20261229000000_social_verification.sql`.

- **대상 플랫폼:** 공개 프로필 주소를 만들 수 있는 `instagram` `facebook` `x` `threads` `tiktok`(`manual_verification_platforms()`, 앱 `canVerifyManually`와 같은 목록, `tests/social-url.test.ts`가 비교). `line` `kakaotalk` `wechat`은 운영자가 열어 볼 프로필이 없어 `UNSUPPORTED_PLATFORM`(화면은 안내만).
- **코드:** `JT-` + 6자(`ABCDEFGHJKMNPQRSTUVWXYZ23456789`, 헷갈리는 글자 제외. 내부 함수 `new_verification_code()`). 공개 소개란에 적는 값이라 비밀이 아니다. 유효 기간 7일(D-12).
- **만료:** 저장된 상태를 바꾸는 크론은 없다. `issued`·`pending`인데 `expires_at`이 지나면 화면·RPC 모두 만료로 본다.

`request_social_verification(p_platform)`

| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `p_platform` | text | ✓ | 위 5개 중 하나 |

**검사 순서:** `AUTH_REQUIRED` → `UNSUPPORTED_PLATFORM` → `LINK_NOT_FOUND`(그 플랫폼을 연결하지 않음) → `ALREADY_VERIFIED`.
**성공:** `{ ok: true, request_id, code, status, expires_at, created }`. 같은 계정 ID로 만료 전인 열린 요청(`issued`/`pending`)이 있으면 그 요청을 그대로 돌려준다(`created: false`, 멱등). 없으면 그 플랫폼의 다른 열린 요청을 `cancelled`로 닫고 새로 만든다(`issued`).

`submit_social_verification(p_request_id)`

**검사 순서:** `AUTH_REQUIRED` → `REQUEST_NOT_FOUND`(본인 요청만) → `REQUEST_NOT_OPEN`(승인·거절·취소됨) → `CODE_EXPIRED` → `LINK_CHANGED`(그사이 계정 ID가 바뀜).
**성공:** `{ ok: true, request_id, code, status: 'pending', expires_at }`. `issued` → `pending`, `submitted_at` 기록. 이미 `pending`이면 그대로 성공(멱등).

**표:** `social_verification_requests`(id, user_id, social_link_id → `social_links` ON DELETE CASCADE, platform, handle(요청 당시 계정 ID), code, status `issued`/`pending`/`approved`/`rejected`/`cancelled`, expires_at, submitted_at, handled_by, resolved_at, reject_reason, created_at, updated_at). RLS 기본 거부 + 본인 행 SELECT만. 쓰기는 RPC만. 계정을 지우면 요청도 지워진다.

### 2.16 `save_store_host` / `remove_store_host` / `get_slot_host_store` (JT-312a, D-21a·b)

점포 호스트 전환·해제와 호스트 점포 열람. 모두 `authenticated`만 실행한다(03 4.2).

`save_store_host(p_name, p_store_type, p_area_code, p_address, p_url)` — 일반 계정을 점포 호스트로 전환하거나 점포 정보를 고친다.

| 인자 | 타입 | 설명 |
|---|---|---|
| `p_name` | text | 점포 이름, 앞뒤 공백 제거 후 1~80자 |
| `p_store_type` | text | `restaurant` `bar` `hotel` `guesthouse`(장소 유형 값과 같다. 열 수 있는 모임은 카테고리의 `allowed_venue_types`가 정한다, D-21g) |
| `p_area_code` | text | `areas.code` |
| `p_address` | text | 1~200자 |
| `p_url` | text | 점포 주소. `store_url_kind`가 허용해야 한다: https만, 사용자 정보·포트·IP·공백 거절, 단축 URL 거절, 구글 지도(`google.com/maps`, `maps.google.com`)·네이버 지도·카카오맵은 종류를 구분하고 나머지 https는 홈페이지(`website`). 호스트 부분만 소문자로 저장 |

**검사 순서:** `AUTH_REQUIRED` → `PROFILE_INCOMPLETE`(온보딩 전, 정지, 탈퇴) → `INVALID_INPUT`(이름·주소 길이, 점포 유형, 지역) → `INVALID_STORE_URL`.
**성공:** `{ ok: true, venue_id }`. 그 계정 전용 장소(`venues.source='store'`, `owner_user_id`, `verification_status='approved'`, 좌표 없음, `max_concurrent_slots=1`)를 만들거나 고치고(다시 전환하면 같은 장소를 다시 연다. 제휴 장소에 연결된 동안은 닫힌 채로 둔다, JT-312b), `store_hosts`에 점포 주소와 종류를 저장한다. 주인은 닫힌 자기 장소도 읽는다(정책 `read_own_store`, 03 3.1).

`remove_store_host()` — **검사 순서:** `AUTH_REQUIRED` → `NOT_STORE_HOST` → `STORE_HAS_TABLES`(그 점포에 `open`·`confirmed`·`full` 모임이 있음). **성공:** `{ ok: true }`. `store_hosts` 행을 지우고(제휴 장소 연결도 함께 끝난다) 점포 장소를 비활성으로 둔다(지난 모임은 그대로).

`get_slot_host_store(p_slot_id)` — 행 배열을 반환한다: `out_user_id`, `out_name`(점포 이름), `out_url`, `out_kind`(`google_maps` `naver_map` `kakao_map` `website`). 비로그인, 호스트 본인, Women Only 슬롯의 비참가 비여성, 차단 관계(방향 무관)면 빈 배열(BR-16). 호스트가 점포 호스트가 아니어도 빈 배열. 점포 주소는 호스트가 되는 조건이라 공개 토글이 없다(D-21 ③).

탈퇴(`users.deleted_at` 기록)하면 트리거 `users_close_store_on_delete`가 점포 행을 지우고 점포 장소를 닫는다.

## 3. 서버 전용 RPC (service role)

클라이언트에서 호출하면 권한 오류(시스템 오류)가 난다. Route Handler/Server Action에서 `lib/supabase/admin.ts`로만 호출한다.

### 3.1 `perform_check_in`

| 인자 | 타입 |
|---|---|
| `p_user_id` | uuid |
| `p_slot_id` | uuid |

**이 함수는 QR 서명을 검증하지 않는다.** 호출 전에 서버가 다음을 확인해야 한다: QR 서명(`venue_id` + HMAC), 요청 사용자 신원, 해당 장소가 슬롯의 장소와 일치하는지, **슬롯의 `checkin_method`가 `venue_qr`인지**.

**체크인 QR 페이로드 (`src/lib/qr`, server-only):** `v1.<venue_id>.<서명>`. 서명은 `base64url(HMAC-SHA256(venue_secrets.qr_secret, "jointable:venue-qr:v1:<venue_id>"))`(패딩 없는 43자). 검증은 `verifyVenueQr(payload)` → `{ ok: true, venueId }` / `{ ok: false }`(형식 오류·모르는 버전·키 없음·서명 불일치를 구분하지 않는다). 서명 비교는 상수 시간. `v1`은 키 교체·형식 변경 대비 버전 필드이며 모르는 버전은 거부한다. `qr_secret`은 service role로만 읽고 로그에 남기지 않는다. 클라이언트 번들 포함 여부는 `pnpm check:bundle`이 서명 접두사로 검사한다.

**QR 체크인 Route Handler (`POST /api/slots/{id}/check-in/qr`, JT-403):** 요청 `{ payload: string }`(1~512자, JSON). 같은 출처(`Origin`)만 받는다.
검사 순서: `AUTH_REQUIRED`(401) → `RATE_LIMITED`(429, `retryAfterSeconds` + `Retry-After` 헤더. 사용자·슬롯별 1분 5회, 3.7) → `SLOT_NOT_FOUND`(404, 세션으로 보이지 않는 슬롯) → `USE_HOST_CODE`(슬롯의 `checkin_method`가 `venue_qr`이 아님) → `INVALID_QR`(서명 검증 실패, 형식 오류 포함) → `VENUE_MISMATCH`(QR 장소 ≠ 슬롯 장소) → `perform_check_in`(service role)의 코드.
- rate limit을 서명 검증보다 먼저 둔다(서명 추측 시도도 센다). 방식 확인을 서명보다 먼저 둔다(코드 방식 모임에는 어떤 QR이든 코드 안내가 맞다).
- 성공: `{ ok: true, already: false, checkedInCount }`. `ALREADY_CHECKED_IN`은 성공으로 바꿔 `{ ok: true, already: true, checkedInCount: null }`.
- 실패: `{ ok: false, code }`. 저장소·DB 오류는 `DEFAULT`(500/503)이며 rate limit 저장소가 실패하면 거부한다.

**검사 순서:** `SLOT_NOT_CONFIRMED`(없거나 `confirmed`/`full`이 아님) → `OUT_OF_WINDOW`(시작 30분 전~종료 밖) → `NOT_JOINED`(참가 행 없음) → `ALREADY_CHECKED_IN` → `NOT_JOINED`(상태가 `joined`가 아님: 취소·노쇼).
**성공:** `{ ok: true, checked_in_count: number }`.
**부작용:** 참가 `checked_in`(+`checked_in_at`). **`verified_visits`:** `venue_qr` 슬롯은 즉시 +1, `host_code` 슬롯은 체크인 인원이 `min`에 도달하는 순간 먼저 체크인한 참가자 전원에게 소급 +1 하고 이후에는 본인만 +1(미만이면 증가 없음). 체크인 인원이 장소 혜택의 `min_checked_in` 이상이면 **체크인한 전원**에게 `benefit_redemptions` 발급(이미 있으면 건너뜀). 같은 트랜잭션에서 트리거가 `slots.checked_in_count`를 갱신해 slots Realtime으로 알려진다(JT-406).

### 3.2 `redeem_benefit`

| 인자 | 타입 |
|---|---|
| `p_redemption_id` | uuid |

직원 PIN 검증(`venue_secrets.staff_pin_hash`)은 **앱 서버가 먼저** 수행한다.
**성공:** `{ ok: true }`. **실패:** `ALREADY_REDEEMED_OR_INVALID`(이미 사용했거나 존재하지 않음).

**앱 계층(JT-407, D-14: 참가자 화면에 직원이 PIN 입력).** 서버 액션 `redeemBenefitAction(slotId, benefitId, pin)` → `src/lib/check-in/redeem.ts`(server-only). 순서:
1. 로그인(`AUTH_REQUIRED`). PIN이 숫자 6자리가 아니면 `PIN_FORMAT`(시도로 세지 않음).
2. 사용자 세션(RLS)으로 내 참가가 `checked_in`이고 장소가 있는지, 그 참가에 발급된 이 혜택의 미사용 행(`benefit_redemptions`)이 있는지 본다. 없거나 사용됐으면 `ALREADY_REDEEMED_OR_INVALID`(시도로 세지 않음). 남의 발급 행은 RLS로 보이지 않아 쓸 수 없다.
3. rate limit(3.7): `benefit:pin:<user_id>:<venue_id>` 5분 5회, `benefit:pin-venue:<venue_id>` 10분 30회(여러 계정으로 같은 장소 PIN을 맞히는 것을 막는다). 넘으면 `RATE_LIMITED`, 저장소 오류면 거부(`DEFAULT`). 맞는 PIN도 시도로 센다.
4. 장소의 PIN 해시(`src/lib/qr/venue-secret.ts`의 `loadStaffPinHash`, service role). 없으면 `PIN_NOT_SET`.
5. `verifyStaffPin`(scrypt, 상수 시간 비교). 틀리면 `WRONG_PIN`.
6. `redeem_benefit`(service role). 동시에 두 번 확인하면 하나만 성공하고 나머지는 `ALREADY_REDEEMED_OR_INVALID`.

`PIN_FORMAT` `WRONG_PIN` `PIN_NOT_SET` `RATE_LIMITED`는 RPC 코드가 아니라 앱 코드이며 문구는 `checkIn.benefit.errors.*`에 있다. PIN·해시·사용자 ID는 로그에 남기지 않는다(단계만).

### 3.3 `mark_social_verified`

| 인자 | 타입 | 설명 |
|---|---|---|
| `p_user_id` | uuid | |
| `p_platform` | text | |
| `p_method` | text | `verified_oauth` 또는 `verified_manual` |

**성공:** `{ ok: true }`. **실패:** `INVALID_METHOD`, `LINK_NOT_FOUND`.
계정 ID를 확인하지 않으므로 앱은 쓰지 않는다. 수동 확인은 요청 단위로 처리하는 `admin_resolve_social_verification`(3.16), OAuth 콜백은 계정 ID를 같은 트랜잭션에서 비교하는 `verify_social_oauth`(3.19)를 쓴다.

### 3.4 `resolve_venue_request`

운영자가 점포 확인 결과를 기록한다. **운영자 권한은 앱 서버가 먼저 검증**하고(`runOperatorAction`), JT-805부터 DB도 `p_operator`가 활성 운영자인지 확인한다(G15 해소, 마이그레이션 `20261228000000_venue_request_admin.sql`). D-13: 활성 운영자 누구나 처리하고, 가져간 운영자가 아니어도 마무리할 수 있다. `handled_by`는 마지막으로 처리한 운영자다.

| 인자 | 타입 | 설명 |
|---|---|---|
| `p_request_id` | uuid | |
| `p_operator` | uuid | 처리한 운영자(`users.id`) |
| `p_decision` | text | `approve` 또는 `reject` |
| `p_venue_id` | uuid | 승인할 때 필수. 운영자가 미리 등록한 장소(`source='curated'`, `verification_status='approved'`) |
| `p_approved_start` `p_approved_end` | timestamptz | 점포가 확인해 준 이용 가능 시간대 |
| `p_party_max` | int | 점포가 확인해 준 최대 인원(2 이상) |
| `p_reject_reason` | text | 거절할 때 필수: `closed` `no_group` `too_far` `type_not_allowed` `no_answer` `other` |

**검사 순서:** `NOT_OPERATOR` → `INVALID_DECISION` → `REQUEST_NOT_FOUND` → `REQUEST_NOT_OPEN`(`new`/`contacting`이 아님) → 승인: `VENUE_INVALID`(활성·approved가 아니거나 카테고리의 허용 유형이 아님) → `INVALID_WINDOW` / 거절: `INVALID_REASON`.
**성공:** `{ ok: true }`. 부작용: 요청 상태 변경, 사용자에게 `venue_request_approved`(payload: `request_id`, `venue_id`) 또는 `venue_request_rejected`(payload: `request_id`, `reason`) 알림.

### 3.5 `set_venue_request_contacting`

| 인자 | 타입 |
|---|---|
| `p_request_id` | uuid |
| `p_operator` | uuid |

`NOT_OPERATOR`(활성 운영자가 아님, JT-805) → `new` → `contacting`으로 바꾸고 처리 운영자를 기록한다. `new`가 아니면 `REQUEST_NOT_OPEN`(다른 운영자가 먼저 가져간 경우 포함). 성공 `{ ok: true }`.

### 3.7 `hit_rate_limit` (JT-403, D-16)

| 인자 | 타입 |
|---|---|
| `p_key` | text (1~200자, 개인정보 없이 UUID 등으로: `checkin:qr:<user_id>:<slot_id>`, `benefit:pin:<user_id>:<venue_id>`) |
| `p_max` | int (≥ 1) |
| `p_window_seconds` | int (1~86400) |

시도 한 번을 `rate_limits`(RLS 켬, 정책 없음, 클라이언트 권한 없음)에 기록한다. 고정 창 방식: 창이 지나면 1부터 다시 센다. 하루 지난 행은 호출 100번에 한 번꼴로 지운다.
**성공:** `{ ok: true, allowed: boolean, retry_after_seconds: int }`(허용이면 0). **실패:** `INVALID_INPUT`. 앱 래퍼는 `src/lib/rate-limit.ts`(`RATE_LIMITS`에 규칙 값).

### 3.6 비제휴 장소 등록과 장소 요청 처리 (JT-805, D-13)

비제휴(`curated`) 장소는 운영자 화면에서 `admin_save_curated_venue`로만 만든다(service role만 실행). 사용자는 장소를 등록할 수 없다. 제휴 장소는 `admin_save_venue`(3.14)로 만든다.

| RPC | 검사 | 성공 |
|---|---|---|
| `admin_save_curated_venue(p_operator, p_name_ko, p_name_en, p_venue_type, p_area_code, p_address, p_latitude, p_longitude, p_official_url, p_standing_approval, p_max_party_size, p_active, p_venue_id?)` | `NOT_OPERATOR` → `INVALID_INPUT`(한국어 이름 1~100자, 영어 이름 100자 이하, 주소 1~200자, `venue_type`은 비제휴를 허용하는 카테고리(`allow_non_partner_venue`)의 `allowed_venue_types` 안(현재 `restaurant`), 있는 지역, 위도·경도 범위, 웹사이트는 `https://` 500자 이하, 상시 허용이면 최대 인원 2~12, 상시 허용·표시 여부 필수) → `VENUE_NOT_FOUND`(고칠 때 비제휴 장소가 아님) | `{ ok, venue_id, created }` |

저장 값: `source='curated'`(`is_partner`는 자동 `false`), `verification_status='approved'`, `max_concurrent_slots=1`, `standing_approval`(점포가 단체를 항상 받는다고 확인한 경우만 `true`), `max_party_size`(상시 허용일 때만 저장, 아니면 NULL). 비제휴 장소는 `host_code` 체크인이라 QR 서명 키를 만들지 않는다. 삭제는 없고 `active = false`로 숨긴다.

**처리 절차(D-13):** 활성 운영자 누구나 처리한다. 점포 확인은 앱 밖(전화)에서 하고 앱에는 결과(승인 값 또는 거절 사유)만 남긴다. 점포 연락처와 통화 내용은 저장하지 않는다. 처리 목표는 접수 후 12시간(`REQUEST_TARGET_HOURS`, 넘긴 처리 중 요청은 대기열과 운영자 첫 화면에서 강조). 새 요청 알림은 없고(G17) 운영자가 대기열을 본다. 자세한 절차는 `docs/09` 13절.

**앱 계층:** `/admin`(처리할 요청 수, 12시간 넘긴 수, 점포에 알릴 취소 수) → `/admin/requests`(보기 `open`(new+contacting, 오래된 순, 기본) `approved` `notify`(승인 뒤 요청자가 취소: `status='cancelled' AND resolved_at IS NOT NULL`, G14) `rejected` `expired` `cancelled` `all`. 최대 100건) → `/admin/requests/[id]`(요청 내용, 요청자, 답할 시한, 확인 시작, 승인(확인된 장소, 서울 시각 시작·끝(기본: 희망 시각부터 3시간), 최대 인원(기본: 요청 인원)), 확인된 장소 추가, 거절(사유 6종)). 읽기는 service role(`venue_requests`는 요청자 본인 행만 RLS로 보인다). Server Action `startContactingAction` `approveRequestAction` `rejectRequestAction` `saveCuratedVenueAction` → `runOperatorAction`. 감사: `venue_request.contacting`, `venue_request.approve`(detail `{ venue_id, party_max }`), `venue_request.reject`(detail `{ reason }`), `venue.create_curated`·`venue.update_curated`(대상 `curated_venue`, detail `{ active, standing_approval, request_id? }`). 장소 이름·주소·요청 메모는 감사 로그에 넣지 않는다. `src/lib/admin/venue-requests.ts`, 입력 규칙은 `src/lib/admin/request-fields.ts`.

### 3.8 이메일 알림 발송 (JT-605, D-4)

이메일로도 보내는 알림: `slot_confirmed` `slot_auto_cancelled` `slot_cancelled`(JT-804) `host_promoted` `venue_request_approved` `venue_request_rejected` `venue_request_expired` `social_verification_approved` `social_verification_rejected`(JT-502) `reminder`(I-7, `email_notification_types()`). 확정 해제만 인앱만.

- **상태:** `notifications.email_state` = `none`(대상 아님) → `pending` → `sending` → `sent` / `skipped`(수신 끔, 주소 없음, 하루 지난 알림) / `failed`(3회 실패). 넣을 때 트리거가 정하고 클라이언트는 바꿀 수 없다. 배포 전에 있던 알림은 `none`이라 보내지 않는다.
- `claim_email_notifications(p_limit)` (service role만): 받을 수 없는 행을 `skipped`로 닫고, `pending`(또는 10분 넘게 멈춘 `sending`) 행을 최대 100개 `sending`으로 바꿔 돌려준다(`out_id` `out_user_id` `out_type` `out_payload` `out_email` `out_locale` `out_created_at`). 주소는 `auth.users.email`을 우선한다. 언어는 `users.locale`, 없으면 `en`.
- `finish_email_notification(p_id, p_sent)` (service role만): 성공이면 `sent`, 실패면 3회째에 `failed`, 그 전에는 `pending`(다음 실행에서 다시 보냄).
- `disable_email_notifications(p_user_id)` (service role만): 메일의 원클릭 수신 거부. 앱 서버가 링크 서명을 확인한 뒤 부른다.
- `request_email_dispatch()` (pg_cron 전용): 보낼 것이 있을 때만 pg_net으로 앱의 `/api/cron/email`을 POST한다. Vault 값이 없으면 아무것도 하지 않는다.

**앱 계층:** `POST /api/cron/email`(Authorization: `Bearer EMAIL_CRON_SECRET`) → `src/lib/email/dispatch.ts`가 가져간 알림을 언어별로 문구(인앱 알림과 같은 키)로 만들어 Resend로 보낸다. 같은 알림은 `Idempotency-Key: notification-<id>`로 한 번만 발송된다. `List-Unsubscribe`(원클릭) 헤더를 붙인다. 로그에는 건수·상태 코드만 남긴다.
`POST /api/email/unsubscribe?u=&t=`: HMAC(`EMAIL_LINK_SECRET`) 서명이 맞으면 수신을 끈다. 같은 주소를 그냥 열면(GET) 아무것도 바꾸지 않고 `/me`로 보낸다.

**운영 설정(배포 시 1회)**

1. Resend에서 보내는 도메인을 인증하고 앱 서버 환경변수 `RESEND_API_KEY` `EMAIL_FROM` `APP_URL` `EMAIL_CRON_SECRET` `EMAIL_LINK_SECRET`을 넣는다(`.env.example`).
2. Supabase Vault에 비밀값 두 개: `SELECT vault.create_secret('https://<앱 주소>/api/cron/email', 'email_dispatch_url');` `SELECT vault.create_secret('<EMAIL_CRON_SECRET과 같은 값>', 'email_cron_secret');`
3. pg_cron 등록은 마이그레이션(`20261221000000_cron_jobs.sql`, JT-901)이 한다. Vault 값을 넣기 전에는 1분마다 빈 실행만 한다.
4. Apple 로그인 사용자(숨긴 이메일 `@privaterelay.appleid.com`)에게 전달되려면 Apple Developer의 Sign in with Apple for Email Communication에 보내는 도메인과 `EMAIL_FROM` 주소를 등록한다. 등록하지 않으면 Apple이 메일을 버린다(앱에서는 `sent`로 보인다).

### 3.9 정기 작업과 감시 (JT-901)

마이그레이션 `20261221000000_cron_jobs.sql`이 pg_cron 확장을 켜고 잡을 등록한다(같은 이름이면 갱신).

| 잡 | 주기 | 실행 |
|---|---|---|
| `jt-slot-maintenance` | 5분 | `slot_maintenance()` (6절) |
| `jt-email-dispatch` | 1분 | `request_email_dispatch()` (3.8). Vault 값이 없으면 아무것도 하지 않는다 |
| `jt-cron-history-purge` | 매일 03:17 UTC | `cron.job_run_details`에서 7일 지난 실행 기록 삭제 |

- **감시 대상** `cron_monitors(job_name, max_lag)`: `jt-slot-maintenance` 15분, `jt-email-dispatch` 5분(운영 값). RLS 켜짐, 정책 없음(클라이언트 접근 차단). 값을 바꾸려면 SQL 편집기에서 `UPDATE cron_monitors SET max_lag = INTERVAL '...' WHERE job_name = '...';`
- **`cron_health()`** (service role만): 감시 대상마다 `job_name` `active` `last_status`(가장 최근 실행) `last_run_at` `last_success_at` `healthy`. `healthy` = 잡이 등록·활성 AND 마지막 성공이 `max_lag` 안 AND 가장 최근 실행이 `failed`가 아님. 실행 기록이 없으면(배포 직후) 비정상이다.
- **앱 계층:** `GET /api/health/cron`(Authorization: `Bearer CRON_HEALTH_SECRET`, `src/lib/cron/health.ts`). 모두 정상이면 200, 하나라도 비정상이거나 감시 대상이 없으면 503. 본문은 `{ ok, jobs: [{ name, healthy, active, lastStatus, lastRunAt, lastSuccessAt }] }`(개인정보 없음). 비밀값이 틀리면 401, 설정이 없으면 503 `NOT_CONFIGURED`, 조회 실패는 503 `CHECK_FAILED`(DB 메시지는 내보내지 않는다). `Cache-Control: no-store`.

**운영 설정(배포 시 1회)**

1. 앱 서버 환경변수 `CRON_HEALTH_SECRET`(긴 무작위 문자열, `.env.example`).
2. 외부 업타임 모니터(사용자 지정 헤더를 지원하는 것)에 `GET https://<앱 주소>/api/health/cron`, 헤더 `Authorization: Bearer <CRON_HEALTH_SECRET>`, 5분 간격, 200이 아니면 알림으로 등록한다. 배포 직후 첫 실행 전에는 503이므로 등록은 배포 5분 뒤에 한다.
3. 수동 확인(SQL 편집기): `SELECT * FROM cron_health();` 실패 내용은 `SELECT j.jobname, d.status, d.return_message, d.start_time FROM cron.job_run_details d JOIN cron.job j USING (jobid) ORDER BY d.start_time DESC LIMIT 20;`

### 3.10 운영자 역할과 감사 로그 (JT-801, D-3)

마이그레이션 `20261222000000_operators.sql`. 역할은 하나(`operators` 행이 있고 `revoked_at`이 비면 운영자)다. 부여·회수는 SQL 편집기에서만 한다(`docs/09-operators.md`).

| 대상 | 내용 |
|---|---|
| `operators(user_id PK → users, granted_by, note, created_at, revoked_at)` | RLS 켬, 정책 없음, anon·authenticated 권한 없음. 회수는 행을 지우지 않고 `revoked_at`을 채운다 |
| `admin_audit_log(id, operator_id, action, target_type, target_id, result, detail, created_at)` | 추가만 한다. 클라이언트 권한 없음, service role은 SELECT만(INSERT·UPDATE·DELETE 불가). `operator_id`에 외래 키를 두지 않아 계정이 지워져도 기록이 남는다. `action`은 `<대상>.<동사>`(예: `session.mfa_verified`), `result`는 `ok` 또는 오류 코드, `detail`은 4KB 이하 JSON 객체(분류 값만, 개인정보·자유 입력 금지) |
| `am_i_operator()` | authenticated가 **자기 자신**이 활성 운영자인지만 받는다(`boolean`). proxy의 `/admin` 판정에 쓴다 |
| `log_admin_action(p_operator, p_action, p_result, p_target_type?, p_target_id?, p_detail?)` | service role만. 활성 운영자가 아니면 `NOT_OPERATOR`, 형식 위반은 `INVALID_INPUT`. 성공 `{ ok: true, id }` |

**앱 계층**

- `/admin` 접근(`src/lib/admin/access.ts`): 로그인 → 운영자(`am_i_operator`) → 2단계 인증(JWT `aal` = `aal2`, TOTP). 운영자가 아니면 403, 운영자인데 `aal1`이면 `/admin/mfa`로 303.
- proxy(`src/proxy.ts`)가 첫 관문이다. 403 화면은 정적 페이지 `/forbidden`의 HTML을 받아 상태 403, `Cache-Control: private, no-store`로 직접 응답한다(Cache Components에서 rewrite하면 정적 셸의 200이 나가기 때문). 화면이 아닌 요청(POST 등)은 본문 없는 403.
- 페이지와 Server Action은 `src/lib/admin/guard.ts`로 다시 확인한다. Server Action은 어느 주소로도 호출할 수 있어(Next-Action 헤더) proxy만 믿지 않는다. 운영자 Action은 모두 `runOperatorAction(entry, run)`을 거친다: 권한이 없으면 실행하지 않고 `{ ok: false, code: 'FORBIDDEN' }`(서버 로그 `admin/action forbidden`), 실행하면 결과(`ok` 또는 오류 코드, 예외는 `SYSTEM`)와 함께 `log_admin_action`으로 기록한다. 기록이 실패하면 결과는 그대로 돌려주고 서버 로그 `admin/audit write failed`(error)를 남긴다.
- 2단계 인증 화면(`/admin/mfa`): 인증 앱 등록(QR·설정 키)은 브라우저가 Supabase Auth MFA API로 하고, 코드 검증은 Server Action `verifyMfaAction`(`src/lib/admin/mfa.ts`)이 한다: 운영자 확인 → `hit_rate_limit`(`admin:mfa:<user_id>`, 5분 5회, `RATE_LIMITS.adminMfa`) → `challengeAndVerify`(세션 쿠키가 aal2로 바뀜) → `session.mfa_verified` 기록. 결과 코드 `INVALID_CODE` `RATE_LIMITED` `FORBIDDEN` `SYSTEM`. 로컬 Supabase Auth는 MFA 검증 횟수를 제한하지 않았다(오답 40회 모두 422). 로그인한 운영자 본인의 토큰으로 Auth API를 직접 부르는 경로는 이 제한 밖이다(`docs/09-operators.md` 7절).

### 3.11 신고 처리 (JT-802)

마이그레이션 `20261223000000_report_handling.sql`.

- `reports`에 처리 칸 `handled_by`(마지막으로 바꾼 운영자) `handled_at` `resolution_note`(1~500자, 운영자 메모)를 더했다. 신고자는 본인 신고를 읽을 수 있으므로 `authenticated`의 SELECT를 칸 단위(`id` `reporter_id` `target_user_id` `slot_id` `reason` `detail` `status` `created_at`)로 좁혀 처리 칸을 뺐다. 신고자에게 처리 결과를 알리지 않는다.
- `admin_set_report_status(p_report_id, p_operator, p_expected, p_status, p_note?)` (service role만):

| 순서 | 검사 | 실패 코드 |
|---|---|---|
| 1 | `p_operator`가 활성 운영자(`operators`, 회수 안 됨) | `NOT_OPERATOR` |
| 2 | `p_expected`는 네 상태 중 하나, `p_status`는 `reviewing` `resolved` `dismissed`, 메모(앞뒤 공백 제거) 500자 이하 | `INVALID_INPUT` |
| 3 | 신고가 있다(행 잠금) | `REPORT_NOT_FOUND` |
| 4 | 현재 상태 = `p_expected`(다른 운영자가 먼저 바꿨으면 덮어쓰지 않는다. 현재 상태를 `status`로 돌려준다) | `REPORT_STALE` |
| 5 | 전이 허용: `new` → `reviewing`·`resolved`·`dismissed`, `reviewing` → `resolved`·`dismissed`, `resolved`·`dismissed` → `reviewing`(다시 열기) | `INVALID_TRANSITION` |

성공하면 상태·`handled_by`·`handled_at`을 바꾸고 `{ ok: true, status }`. 메모는 `p_note`가 NULL이면 그대로, 공백뿐이면 지우고, 아니면 바꾼다.

**앱 계층:** `/admin/reports`(큐: `?status=open|new|reviewing|resolved|dismissed|all&user=<uuid>`, 처리할 것은 오래된 순, 최대 100건, 상태별 건수) → `/admin/reports/[id]`(상세와 상태 바꾸기). 사람을 누르면 그 사람이 신고자나 대상인 신고만 거른다. Server Action `setReportStatusAction` → `runOperatorAction`(감사 `report.set_status`, 대상 `report`, detail `{ from, to, has_note }`, 메모 내용은 넣지 않는다). `src/lib/admin/reports.ts`.

### 3.12 사용자 정지·해제 (JT-803)

마이그레이션 `20261224000000_user_suspension.sql`.

- 정지 플래그는 기존 `users.is_suspended`다(사용자가 직접 바꿀 수 없다). 사유·이력은 새 표 `user_suspensions`(`user_id` `action`(`suspend`|`unsuspend`) `operator_id`(FK 없음) `note`(1~500자, 필수) `report_id`(선택) `left_tables` `cancelled_tables` `created_at`)에 둔다. RLS를 켜고 `anon`·`authenticated`는 전면 차단, `service_role`은 읽기만 한다(쓰기는 아래 RPC만).
- 정지된 사용자의 개설·합류·장소 요청은 기존 `create_slot`·`join_slot`·`request_venue_slot`이 `PROFILE_INCOMPLETE`로 막는다(01 2.5, 사유 비노출).
- `admin_set_user_suspension(p_user_id, p_operator, p_suspend, p_note, p_report_id?)` (service role만):

| 순서 | 검사 | 실패 코드 |
|---|---|---|
| 1 | `p_operator`가 활성 운영자 | `NOT_OPERATOR` |
| 2 | `p_user_id`·`p_suspend`가 있고, 사유(앞뒤 공백 제거)가 1~500자. `p_report_id`를 주면 그 신고의 대상이 `p_user_id` | `INVALID_INPUT` |
| 3 | 자기 자신이 아님 | `CANNOT_SUSPEND_SELF` |
| 4 | 사용자가 있다(행 잠금) | `USER_NOT_FOUND` |
| 5 | 상태가 바뀐다(정지 중인 사람을 다시 정지하거나 정지되지 않은 사람을 해제하지 않는다. 다른 운영자가 먼저 처리한 경우도 여기서 막힌다) | `ALREADY_SUSPENDED` / `NOT_SUSPENDED` |

탈퇴한 계정(3.18)은 정지할 수 없다: 활성 운영자가 `p_suspend=true`로 `deleted_at`이 있는 사용자를 정지하면 `ACCOUNT_DELETED`(마이그레이션 `20270103000000_suspension_deleted_guard.sql`. 본체를 `admin_set_user_suspension_core`로 이름을 바꾸고 같은 이름의 바깥 함수가 먼저 확인한다. 해제는 막지 않는다). 운영자 화면은 탈퇴한 사람에게 "Deleted" 알약, 프로필 칸 "Deleted their account on {date}", 정지 폼 대신 "Account deleted" 안내를 보인다.

정지하면 그 사용자의 `joined` 참가 중 모임이 `open`·`confirmed`·`full`이고 아직 시작하지 않은 것을 모두 정리한다(모임 id 순으로 잠금). 참가는 `cancelled`(늦은 취소 아님, 매너 점수 차감 없음). 호스트였으면 `leave_slot`과 같이 가장 먼저 합류한 게스트(체크인한 사람 포함, `promote_next_host`)에게 승계(`host_promoted` 알림)하고, 없으면 모임을 취소한다. 그 밖에는 `refresh_slot_status`로 좌석·상태를 다시 계산한다(확정 해제 알림 포함). 정지 대상에게는 알림을 보내지 않는다. 이미 시작한 모임은 건드리지 않는다. 해제는 플래그만 되돌린다(빠진 모임은 복구하지 않는다). 성공하면 이력 한 행을 남기고 `{ ok: true, suspended, left_tables, cancelled_tables }`.

**앱 계층:** `/admin/users`(사용자 id로 열기: GET `?id=<uuid>`면 상세로, 아니면 입력 오류. 정지 중인 사용자 최근 순 최대 100명) → `/admin/users/[id]`(상태, 가입일, 신고 수, 예정 모임 최대 20개, 정지 이력 최근 20건, 정지·해제 폼). 신고 큐·상세의 사람 옆 "Manage user"로 들어오며, 신고 상세의 신고 대상에서 들어오면 `?report=<신고 id>`로 그 신고를 이력에 연결한다. Server Action `setUserSuspensionAction` → `runOperatorAction`(감사 `user.suspend`|`user.unsuspend`, 대상 `user`, detail `{ has_report }`, 사유 내용은 넣지 않는다). `src/lib/admin/users.ts`.

**사용자 화면:** 정지된 사용자에게 `PROFILE_INCOMPLETE`가 오면 온보딩 시트(이미 온보딩해서 `ALREADY_ONBOARDED`로 실패한다) 대신 일반 안내(`errors.accountRestricted`, "정지"라는 말 없음)를 보인다. 개설·장소 요청 화면은 진입할 때 `users.is_suspended`(본인 행)를 보고 안내 상태를 보이고, 합류는 `join_slot`이 `PROFILE_INCOMPLETE`를 돌려주면 본인 `is_onboarded`를 확인해 안내 문구를 띄운다. 진입 뒤 정지되어 개설·요청을 보낼 때 `PROFILE_INCOMPLETE`가 오면 기존 문구를 쓴다.

### 3.13 모임 강제 취소 (JT-804)

마이그레이션 `20261225000000_slot_force_cancel.sql`. 01 S9·G18.

- 취소 기록 표 `slot_cancellations`(모임당 1행: `slot_id` UNIQUE, `operator_id`(FK 없음), `reason`(`venue_unavailable` `safety` `host_request` `other`), `note`(1~500자, 필수), `report_id`(선택), `previous_status`, `cancelled_participants`, `checked_in_kept`, `created_at`). RLS를 켜고 `anon`·`authenticated`는 전면 차단, `service_role`은 읽기만 한다(쓰기는 아래 RPC만).
- 새 알림 `slot_cancelled`(payload `{ slot_id }`): 인앱 + 이메일(`email_notification_types()`에 추가). 문구에 사유는 없다(04 S7).
- `admin_cancel_slot(p_slot_id, p_operator, p_reason, p_note, p_report_id?)` (service role만):

| 순서 | 검사 | 실패 코드 |
|---|---|---|
| 1 | `p_operator`가 활성 운영자 | `NOT_OPERATOR` |
| 2 | 사유 코드가 네 값 중 하나, 메모(앞뒤 공백 제거) 1~500자. `p_report_id`를 주면 그 신고의 모임이 `p_slot_id` | `INVALID_INPUT` |
| 3 | 모임이 있다(행 잠금) | `SLOT_NOT_FOUND` |
| 4 | 모임이 `open`·`confirmed`·`full`이고 종료 시각 전(진행 중이어도 된다). 취소·완료됐거나 종료 시각이 지났으면 거부(다른 운영자가 먼저 취소한 경우도 여기서 막힌다) | `SLOT_CLOSED` |

성공하면 한 트랜잭션에서: 정리 전 활성 참가자(`joined`·`checked_in`, 호스트 포함) 전원에게 `slot_cancelled` 알림 → `joined` 참가는 `cancelled`(늦은 취소 아님, 매너 점수 차감 없음, 시간대 점유 해제) → `checked_in` 참가는 그대로(방문 기록·혜택 유지) → 모임 `cancelled` → 기록 한 행. 반환 `{ ok: true, cancelled_participants, checked_in_kept, notified }`. 불변식 5(취소된 모임에 `joined` 없음)를 만족한다. 비제휴 승인 요청으로 만든 모임이면 요청은 `used_slot_id`가 남은 채 그대로다(점포 통지는 운영 절차, G14).

**앱 계층:** `/admin/tables`(모임 id로 열기: GET `?id=<uuid>`, 종료 전 `open`·`confirmed`·`full` 모임을 시작이 가까운 순으로 최대 100개) → `/admin/tables/[id]`(모임 정보, 참가자 명단(이름·역할·상태), 이 모임의 신고, 취소 기록, 강제 취소 폼). 신고 큐·상세, 사용자 상세의 예정 모임, 감사 기록의 모임 링크가 이 화면으로 온다(취소·완료된 모임도 열린다). 신고 상세에서 들어오면 `?report=<신고 id>`로 그 신고를 취소 기록에 연결한다. Server Action `cancelSlotAction` → `runOperatorAction`(감사 `slot.cancel`, 대상 `slot`, detail `{ reason, has_report }`, 메모 내용은 넣지 않는다). `src/lib/admin/tables.ts`.

### 3.14 제휴 장소·혜택·QR·직원 PIN 관리 (JT-807)

마이그레이션 `20261226000000_venue_admin.sql`. 대상은 제휴 장소(`source = 'partner'`)뿐이다. 삭제는 없고 장소·혜택은 `active = false`로 숨긴다(모임 기록과 발급된 혜택 보존). 네 함수 모두 service role만 실행하며, 1번 검사는 `p_operator`가 활성 운영자인지(`NOT_OPERATOR`)다. 별도 이력 표는 없고 감사 로그(`admin_audit_log`)에 남긴다.

| RPC | 검사(2번부터) | 성공 |
|---|---|---|
| `admin_save_venue(p_operator, p_name_ko, p_name_en, p_venue_type, p_area_code, p_address, p_latitude, p_longitude, p_official_url, p_max_concurrent_slots, p_active, p_venue_id?)` | `INVALID_INPUT`(한국어 이름 1~100자, 영어 이름 100자 이하, 주소 1~200자, `venue_type` 7종, 있는 지역, 위도·경도 범위, 웹사이트는 `https://`로 시작하는 500자 이하, 동시 모임 1~20. 빈 영어 이름·웹사이트는 NULL) → `VENUE_NOT_FOUND`(고칠 때 제휴 장소가 아님) | `{ ok, venue_id, created, upcoming_tables }`. 만들 때 `source='partner'`, `verification_status='approved'`, QR 서명 키(32바이트)를 같은 트랜잭션에서 만든다. `upcoming_tables`는 끝나지 않은 모임 수(숨겨도 그 모임은 진행된다) |
| `admin_rotate_venue_qr(p_venue_id, p_operator)` | `INVALID_INPUT` → `VENUE_NOT_FOUND` | `{ ok }`. 새 키로 바꾼다. 이전에 인쇄한 QR은 바로 서명 검증에 실패한다 |
| `admin_set_staff_pin(p_venue_id, p_operator, p_pin_hash)` | `INVALID_INPUT`(해시 형식 `scrypt$N$r$p$<salt 22자>$<키 43자>`, PIN 원문 거부) → `VENUE_NOT_FOUND` | `{ ok }`. `venue_secrets.staff_pin_hash`만 바꾼다 |
| `admin_save_benefit(p_venue_id, p_operator, p_text, p_min_checked_in, p_active, p_valid_from?, p_valid_to?, p_benefit_id?)` | `INVALID_INPUT`(문구는 객체, 키는 `en` `ko` `ja` `zh`만, `en`·`ko` 필수, 값은 공백 제거 후 1~200자 문자열(`benefit_text_valid`). 기준 인원 1~12, 기간 둘 다 있으면 시작 < 끝) → `VENUE_NOT_FOUND` → `BENEFIT_NOT_FOUND`(고칠 때 그 장소의 혜택이 아님. 장소를 옮기지 않는다) | `{ ok, benefit_id, created }`. 문구 값의 앞뒤 공백을 지워 저장하고, 고칠 때는 문구 전체를 바꾼다 |

**직원 PIN:** 숫자 6자리, 같은 숫자 반복(111111)·연속(123456, 987654)은 앱이 거부한다. 앱 서버가 Node 내장 scrypt(N=16384, r=8, p=1, salt 16바이트)로 해시하고 해시만 DB로 보낸다(`src/lib/admin/staff-pin.ts`, 검증 함수 `verifyStaffPin`은 JT-407에서 쓴다). PIN은 다시 보여 주지 않고 새로 설정만 한다. 6자리는 경우의 수가 적어 해시만으로 지킬 수 없으므로 검증 경로(JT-407)는 반드시 시도 횟수를 제한한다.

**테이블 QR:** 페이로드는 체크인과 같은 `v1.<venue_id>.<서명>`(3.1, URL 아님). 서버가 키를 읽어 서명하고 QR 모듈 행렬만 화면에 넘긴다(`src/lib/qr/print.ts`, `qrcode-generator`, 오류 정정 M). 내려받기는 `GET /api/admin/venues/<id>/qr`(운영자·2단계 인증을 다시 확인, 아니면 401/403, `private, no-store`, 흰 바탕 검은 모듈의 SVG 첨부 파일). PDF는 인쇄 화면(`/admin/venues/<id>/qr`)에서 브라우저 인쇄 창의 'PDF로 저장'으로 만든다. 인쇄 카드 문구는 영어와 한국어를 함께 싣는다.

**앱 계층:** `/admin/venues`(제휴 장소 목록: 이름, 지역, 종류, 동시 모임, 제공 중인 혜택 수, PIN 설정 여부, 표시 상태. 최대 200곳) → `/admin/venues/new` → `/admin/venues/[id]`(정보 수정, 혜택 목록·추가(발급·사용 수), QR 미리 보기·내려받기·인쇄·재발급(확인 칸 필수), 직원 PIN). Server Action `saveVenueAction` `rotateVenueQrAction` `setStaffPinAction` `saveBenefitAction` → `runOperatorAction`. 감사: `venue.create`·`venue.update`(대상 `venue`, detail `{ active }`), `venue.rotate_qr`, `venue.set_pin`(PIN·해시 없음), `benefit.create`·`benefit.update`(대상 `venue`, detail `{ active, benefit_id }`). 이름·주소·문구는 감사 로그에 넣지 않는다. `src/lib/admin/venues.ts`, 입력 규칙은 `src/lib/admin/venue-fields.ts`. `venue_secrets`를 읽는 코드는 `src/lib/qr/venue-secret.ts` 하나뿐이다(PIN은 설정 여부만 읽는다).

### 3.15 숙소 등록·로비 QR 관리 (JT-809)

마이그레이션 `20261227000000_hotel_admin.sql`. 삭제는 없고 숙소는 `active = false`로 숨긴다. 두 함수 모두 service role만 실행하며, 1번 검사는 `p_operator`가 활성 운영자인지(`NOT_OPERATOR`)다. 기록은 감사 로그(`admin_audit_log`)에 남긴다.

| RPC | 검사(2번부터) | 성공 |
|---|---|---|
| `admin_save_hotel(p_operator, p_name, p_area_code, p_address, p_latitude, p_longitude, p_active, p_hotel_id?)` | `INVALID_INPUT`(이름 1~100자, 주소 1~200자, 있는 지역, 위도·경도 범위, 표시 여부 필수. 앞뒤 공백 제거) → `HOTEL_NOT_FOUND`(고칠 때 없는 숙소) | `{ ok, hotel_id, created, guests }`. 만들 때 로비 코드(`qr_code`)를 DB가 만든다. 운영자는 코드를 입력하거나 고칠 수 없다. `guests`는 이 숙소를 `users.current_hotel_id`로 둔 사용자 수(숨겨도 값은 그대로 둔다) |
| `admin_rotate_hotel_code(p_hotel_id, p_operator)` | `INVALID_INPUT` → `HOTEL_NOT_FOUND` | `{ ok }`. 새 코드로 바꾼다. 이전에 인쇄한 로비 QR은 바로 "잘못된 코드"(숙소 없는 피드, 04 S0)가 된다. 이미 들어온 사용자의 `current_hotel_id`와 컨텍스트 쿠키(숙소 id)는 그대로다 |

**로비 코드:** `'h-' || base64url(12바이트 무작위)`(18자, 내부 함수 `new_hotel_code()`, 클라이언트 실행 불가). 앱의 `hotelCodeSchema`(`^[A-Za-z0-9_-]{1,64}$`)에 맞는다. 공개 값이라 비밀이 아니지만 추측해서 다른 숙소 컨텍스트를 만들 수 없도록 무작위로 둔다. 시드의 읽기 쉬운 코드(`h-mono-hongdae` 등)는 로컬 개발용이다.

**숨김:** `hotels`의 RLS `read_all`이 `active`만 보여 주므로 숨긴 숙소의 로비 코드는 진입에서 찾을 수 없고, 피드 머리(`cachedHotel`)도 숙소를 보이지 않는다. 저장에 성공하면 앱이 피드 숙소 캐시 태그 `master:hotels`를 바로 비운다(`updateTag`, 이름·지역·숨김이 몇 분 기다리지 않고 반영).

**로비 QR:** 내용은 `<APP_URL>/?h=<qr_code>`. 인쇄물은 배포 주소를 가리켜야 하므로 요청 주소가 아니라 서버 환경변수 `APP_URL`(이메일 링크와 같은 값)을 쓴다. 없거나 http(s)가 아니면 화면에 설정 안내를 보이고 내려받기는 503. 모듈 행렬은 서버가 만든다(`qrMatrix`, 테이블 QR과 같은 `src/lib/qr/print.ts`). 내려받기 `GET /api/admin/hotels/<id>/qr`(운영자·2단계 인증을 다시 확인, 아니면 401/403, `private, no-store`, SVG 첨부 파일). PDF는 인쇄 화면(`/admin/hotels/<id>/qr`)에서 브라우저의 'PDF로 저장'. 인쇄 카드 문구는 영어와 한국어를 함께 싣는다.

**앱 계층:** `/admin/hotels`(숙소 목록: 이름, 지역, 도보 시간이 있는 장소 수, 표시 상태. 최대 200곳) → `/admin/hotels/new` → `/admin/hotels/[id]`(정보 수정, 현재 숙소로 둔 사용자 수, 도보 시간 수, 로비 QR 미리 보기·링크·내려받기·인쇄·재발급(확인 칸 필수)). Server Action `saveHotelAction` `rotateHotelCodeAction` → `runOperatorAction`. 감사: `hotel.create`·`hotel.update`(대상 `hotel`, detail `{ active }`), `hotel.rotate_code`. 이름·주소는 감사 로그에 넣지 않는다. `src/lib/admin/hotels.ts`, 입력 규칙은 `src/lib/admin/hotel-fields.ts`. 도보 시간 입력은 3.17(JT-808, D-7).

### 3.16 SNS 수동 인증 처리 (JT-806, D-12)

`admin_resolve_social_verification(p_request_id, p_operator, p_decision, p_reject_reason?)` (service role만). 활성 운영자 누구나 처리한다. 처리 목표는 **확인 요청(`submitted_at`) 후 24시간**이다(앱 `VERIFICATION_TARGET_HOURS`, 운영자 알림은 없고 대기열·첫 화면 요약에서 강조).

**검사 순서:** `NOT_OPERATOR` → `INVALID_DECISION`(`approve`/`reject`) → `REQUEST_NOT_FOUND` → `REQUEST_NOT_OPEN`(`pending`이 아님: 코드만 받은 요청, 다른 운영자가 먼저 처리, 사용자가 다시 요청해 취소됨) → `CODE_EXPIRED` → 승인: `LINK_CHANGED`(계정 ID가 바뀜) / 거절: `INVALID_REASON`(`code_not_found` `account_not_found` `private_account` `other`).
**성공:** `{ ok: true }`. 승인하면 `social_links.verification = 'verified_manual'`, `verified_at`을 기록해 확인 배지(`is_trust_verified`, D-21: 호스트 자격은 연결만으로 이미 있다)가 바로 붙고 알림 `social_verification_approved` `{ request_id, platform }`. 거절하면 알림 `social_verification_rejected` `{ request_id, platform, reason }`. 두 알림 모두 이메일로도 간다(3.8). 거절 후 사용자는 새 코드로 다시 요청할 수 있다.

**앱 계층:** `/admin/verifications`(보기 `pending`(기본, 만료 전, 먼저 요청한 순) `approved` `rejected` `all`(코드만 받은 요청 제외), 최대 100건, 24시간 초과 강조) → `/admin/verifications/[id]`(계정, 찾을 코드, 요청자, 요청·답할 시한·코드 유효 기한, 공개 프로필 열기(새 탭, referrer 없음), 승인(“소개란에서 코드를 찾았어요” 확인 칸 필수)·거절(사유)). 첫 화면(`/admin`)에 확인할 건수와 24시간 초과 건수. Server Action `resolveVerificationAction` → `runOperatorAction`. 감사: `social_verification.approve`(detail `{}`), `social_verification.reject`(detail `{ reason }`), 대상 `social_verification`. **계정 ID와 코드는 감사 로그에 넣지 않는다.** 운영자는 캡처를 저장하지 않는다(09 14절). `src/lib/admin/social-verifications.ts`.

### 3.17 숙소 도보 시간 입력 (JT-808, D-7)

마이그레이션 `20261230000000_walk_time_admin.sql`. **D-7: 앱은 도보 시간을 계산하지 않는다.** 운영자가 지도 앱의 도보 경로 시간을 재서 숙소 하나 단위 CSV로 올리고, 그 파일 내용이 그 숙소의 도보 시간 전부가 된다. 값은 1~60분(`venue_walk_times_minutes_range` CHECK). 지도 공급자(상세의 지도 링크)는 아직 정하지 않았다.

`admin_replace_walk_times(p_hotel_id, p_operator, p_rows)` (service role만). `p_rows` = `[{ "venue_id": uuid, "minutes": 1~60 정수 }]`, 최대 500개, 빈 배열이면 모두 지운다.

**검사 순서:** `NOT_OPERATOR` → `HOTEL_NOT_FOUND` → `INVALID_INPUT`(배열이 아님, 501개 이상, 항목 형식, 정수가 아니거나 범위 밖, 같은 장소 두 번) → `VENUE_NOT_FOUND`. 실패하면 아무것도 바꾸지 않는다.
**성공:** `{ ok: true, added, updated, removed, unchanged, total }`. 파일에 없는 장소의 값은 지운다. 숙소 행을 잠가 같은 숙소의 동시 교체를 차례로 처리한다. 숨긴 장소도 받는다(피드는 장소 쪽에서 거른다).

**CSV:** 첫 줄 `hotel_id,venue_id,minutes`(뒤의 다른 열은 무시), 100KB·500줄 이하, UTF-8(BOM 허용), RFC 4180 따옴표. `hotel_id`는 올리는 숙소와 같아야 하고, `minutes`가 비어 있으면 도보 시간 없음(저장하지 않음). 줄 오류(열 부족, 다른 숙소, venue_id 형식, 분 범위, 같은 장소 두 번, 없는 장소)가 하나라도 있으면 저장하지 않고 줄 번호와 함께 모두 보여 준다(`src/lib/admin/walk-times-csv.ts`).

**앱 계층:** `/admin/hotels/[id]`의 "Walk times": 지금 값(가까운 순), 양식 내려받기 `GET /api/admin/hotels/<id>/walk-times`(운영자·2단계 인증 재확인, 아니면 401/403, `private, no-store`, CSV 첨부, UTF-8 BOM. 열 `hotel_id,venue_id,minutes,venue_name,area`: 지금 값이 있는 장소 + 숙소와 같은 지역의 표시 중인 확인된 장소(값 비움). 이름은 스프레드시트 수식이 되지 않게 `'`를 붙인다), 파일 고르기 → "Check file"(미리 보기: 추가·변경·삭제·그대로, 감사 기록 없음) → 저장. Server Action `previewWalkTimesAction` `replaceWalkTimesAction`(저장 때 파일을 다시 확인) → `runOperatorAction`. 감사: `hotel.walk_times`(대상 `hotel`, detail `{ added, updated, removed, total }`, 장소 이름 없음). 저장하면 피드 도보 시간 캐시 태그 `master:walk`를 바로 비운다. `src/lib/admin/walk-times.ts`.

### 3.18 탈퇴 (01 BR-14, D-19)

마이그레이션 `20270102000000_account_deletion.sql`. **결정(D-19):** Me 화면의 버튼으로 본인이 바로 탈퇴한다. 행을 지우지 않고 익명화한다. 같은 이메일로 다시 가입하면 새 계정이다. 정지된 계정은 앱에서 탈퇴할 수 없다(지원 문의).

`delete_account(p_user)` (service role만). 사용자가 직접 부르지 못하게 해 "프로필만 지워지고 로그인은 남은" 상태를 클라이언트가 만들 수 없다.

| 순서 | 검사 | 실패 코드 |
|---|---|---|
| 1 | `p_user`가 있다 | `INVALID_INPUT` |
| 2 | 사용자가 있다(행 잠금) | `USER_NOT_FOUND` |
| 3 | 이미 탈퇴했으면 정리 없이 `{ ok: true, already_deleted: true }`(Auth 단계 재시도용) | |
| 4 | 정지 중이 아니다 | `ACCOUNT_SUSPENDED` |

**정리(한 트랜잭션):** ① 시작 전 `joined` 참가에서 빠진다(3.12 정지와 같은 규칙: 늦은 취소 아님, 호스트면 가장 먼저 합류한 게스트(체크인한 사람 포함)가 승계하고 `host_promoted` 알림, 없으면 모임 취소). ② 처리 중이거나 승인 후 쓰지 않은 장소 요청을 취소(`cancel_venue_request`와 같은 조건. 승인 뒤 취소는 운영자 목록에 표시된다). ③ 지운다: `social_verification_requests` `social_links` `identity_verifications` `notifications` `blocks`(양방향). ④ 운영자였다면 `operators.revoked_at`을 채운다(행은 남김). ⑤ `users`: `email` `avatar_url` `nationality` `age_group` `gender` `current_hotel_id` `locale`을 NULL, `display_name='Traveler'`, `languages='{}'`, `email_notifications=false`, `is_onboarded=false`, `deleted_at=NOW()`.
**남기는 것:** 지난 참가·체크인, 리뷰(쓴 것·받은 것), 신고, 정지 이력, 혜택 사용, 감사 기록, 지난 모임. 다른 사람에게는 이름 없는 "Traveler"로 보이고(로스터 국적·연령대·성별 없음, 인증 배지 없음), 리뷰 대상 목록(`list_my_review_targets`)에서 빠진다.
**성공:** `{ ok: true, left_tables, cancelled_tables, cancelled_requests, already_deleted }`.

**앱 계층:** Server Action `deleteAccountAction` → `runDeleteAccount`(`src/lib/account/delete.ts`): 로그인 세션의 id로 `delete_account`를 부르고, 이어서 Auth Admin API `deleteUser(id, true)`(soft delete: Auth 사용자 행은 남고 이메일·로그인 수단이 지워져 로그인할 수 없고, 같은 이메일로 새 가입이 된다). Auth 단계가 실패하면 오류를 보이고 다시 누르면 된다(`is_onboarded=false`라 그 사이 개설·합류는 `PROFILE_INCOMPLETE`). 성공하면 브라우저는 세션 쿠키만 지운다(`signOut({ scope: "local" })`). 로그에는 사용자 id·이메일을 남기지 않는다.

### 3.19 SNS OAuth 인증 (JT-503, D-6)

마이그레이션 `20270104000000_social_oauth.sql`. **결정(D-6):** OAuth로 인증하는 플랫폼은 **X뿐**이다(`oauth_verification_platforms()` = 앱 `OAUTH_PLATFORMS`). 나머지는 수동 확인(3.16)만. X 계정에도 수동 확인은 대안으로 남는다.

`verify_social_oauth(p_user_id, p_platform, p_handle)` (service role만). `p_handle`은 제공자가 알려 준 사용자 이름이다.

| 순서 | 검사 | 실패 코드 |
|---|---|---|
| 1 | OAuth 대상 플랫폼 | `UNSUPPORTED_PLATFORM` |
| 2 | 그 플랫폼 연결이 있다(행 잠금) | `LINK_NOT_FOUND` |
| 3 | 저장된 계정 ID와 같다(대소문자 무시) | `ACCOUNT_MISMATCH` |
| 4 | 아직 미인증 | `ALREADY_VERIFIED` |

**성공:** `{ ok: true }`. `verification='verified_oauth'`, `verified_at`을 기록해 확인 배지가 바로 붙는다. 그 계정의 열린 수동 요청(`issued`·`pending`)은 `cancelled`(운영자 대기열에서 빠진다). 알림은 보내지 않는다(사용자가 화면에서 결과를 본다). **불일치면 저장된 계정 ID를 바꾸지 않는다**(사용자가 직접 고친다).

**앱 계층(`src/lib/social/oauth/`):** OAuth 2.0 Authorization Code + PKCE(S256).
- `GET /api/social/oauth/[platform]/start`: 로그인한 사용자만(아니면 `/me/trust`). state·PKCE 검증값·사용자 id를 httpOnly 쿠키(`jt_social_oauth`, 경로 `/api/social/oauth/<platform>`, 10분, SameSite=Lax)에 두고 제공자 인증 화면으로 303. X 범위는 `users.read tweet.read`(프로필 읽기만).
- `GET /api/social/oauth/[platform]/callback`: 쿠키를 지우고 → state 일치(상수 시간 비교) → 제공자 `error`면 `cancelled` → 세션 사용자 = 시작한 사용자 → 코드 교환·`GET /2/users/me`로 사용자 이름 → 토큰 폐기(revoke, 실패 무시) → `verify_social_oauth`. 결과는 `/me/trust?oauth=verified|mismatch|cancelled|failed`(303, `private, no-store`). `ALREADY_VERIFIED`는 `verified`로 보낸다.
- **토큰과 사용자 이름은 저장하지 않고 로그에도 남기지 않는다**(단계·HTTP 상태만).
- 환경변수 `X_CLIENT_ID` `X_CLIENT_SECRET`(서버 전용)과 `APP_URL`. 하나라도 없으면 화면에 OAuth 버튼이 없고 start는 `failed`로 돌려보낸다. 제공자 콘솔에 Redirect URI `{APP_URL}/api/social/oauth/x/callback`을 등록한다(11 배포 체크리스트).

### 3.20 본인 인증 (JT-504, D-5)

마이그레이션 `20270105000000_identity_verification.sql`. **결정(D-5):** 사업자는 **Veriff**(신분증·여권 + 셀피). **휴대폰 본인 인증은 MVP에서 뺀다**(한국 실명 인증은 외국인 여행자 대부분이 쓸 수 없다). `identity_verifications.method`의 `phone` 값은 남겨 두지만 앱이 시작하지 않는다.

표 `identity_verification_sessions`(본인 SELECT만, 쓰기는 RPC): `user_id` `provider` `provider_session_id`(유일) `status`(`created` `approved` `declined` `resubmission_requested` `review` `expired` `abandoned`). 원본 정보(이름, 생년월일, 문서 번호, 사진)는 어디에도 저장하지 않는다. 탈퇴하면(`deleted_at`이 채워지면) 트리거가 이 사람의 세션 행을 지운다.

`start_identity_verification(p_user_id, p_provider, p_session_id)` (service role만): `INVALID_INPUT` → `USER_NOT_FOUND` → `ACCOUNT_DELETED` → `ACCOUNT_SUSPENDED` → 세션 행(같은 세션이면 그대로). **성공:** `{ ok: true }`.

`record_identity_decision(p_provider, p_session_id, p_status)` (service role만): `INVALID_INPUT`(모르는 상태) → `REQUEST_NOT_FOUND`(모르는 세션, 탈퇴 등) → 세션 상태 기록(이미 `approved`면 바꾸지 않음) → `approved`면 `identity_verifications(method='id_document', provider)`(이미 있으면 그대로). **성공:** `{ ok: true, verified }`. 사용자는 웹훅 본문(vendorData)이 아니라 세션 행으로 찾는다. 같은 결정이 다시 와도 결과는 같다.

**앱 계층(`src/lib/identity/`):**
- 시작: Server Action `startIdentityAction` → `runStartIdentity`: 로그인 확인 → rate limit(사용자별 1시간 5회, `identity:start`) → Veriff `POST {VERIFF_BASE_URL}/v1/sessions`(헤더 `X-AUTH-CLIENT`, 본문은 `verification.callback`=`{APP_URL}/me/trust?identity=submitted`뿐, 사람 정보를 보내지 않는다) → `start_identity_verification` → 브라우저가 `verification.url`(https만)로 이동. 실패 키: `AUTH_REQUIRED` `RATE_LIMITED` `ACCOUNT_SUSPENDED` `NOT_CONFIGURED` `DEFAULT`.
- 결정 웹훅 `POST /api/identity/veriff/webhook`: 원본 본문으로 `X-HMAC-SIGNATURE`(또는 `VRF-HMAC-SIGNATURE`) = 소문자 hex HMAC-SHA256(`VERIFF_SHARED_SECRET`)을 상수 시간 비교 → `verification.id`·`verification.status`만 읽는다 → `record_identity_decision`. 응답: 처리함·모르는 세션 200(재전송 불필요), 서명 불일치 401, 모양 오류·모르는 상태 400, 설정 없음 503, 저장 실패 500(Veriff가 다시 보낸다). **본문(신원 정보, IP)은 로그에 남기지 않는다**(단계·상태만).
- 환경변수 `VERIFF_API_KEY` `VERIFF_SHARED_SECRET` `VERIFF_BASE_URL`(서버 전용)과 `APP_URL`. 하나라도 없으면 화면에 시작 버튼이 없다.
- 결과 알림은 보내지 않는다. 화면이 최근 시도 상태를 보여 준다(04 S6).

### 3.21 점포와 제휴 장소 연결 (JT-312b, D-21i·j·k)

마이그레이션 `20270114000000_store_partner_link.sql`. `store_hosts.partner_venue_id`(유일, 장소가 지워지면 NULL)와 `linked_at`(둘은 함께 비거나 함께 찬다). 두 함수 모두 service role만 실행하며 1번 검사는 `NOT_OPERATOR`다. 기록은 감사 로그에 남긴다.

| RPC | 검사(2번부터) | 성공 |
|---|---|---|
| `admin_link_store(p_operator, p_user_id, p_venue_id)` | `INVALID_INPUT`(인자 없음) → `STORE_NOT_FOUND`(점포 호스트 아님, 행을 잠근다) → (같은 장소에 이미 연결돼 있으면 그대로 성공) → `STORE_ALREADY_LINKED`(다른 장소에 연결됨, 먼저 해제) → `VENUE_NOT_FOUND`(`source='partner'`이고 활성인 장소만) → `VENUE_ALREADY_LINKED`(다른 점포가 연결됨, 1대 1) → `STORE_HAS_TABLES`(자기 장소에 `open`·`confirmed`·`full` 모임) | `{ ok, venue_id }`. 연결을 기록하고 자기 장소를 닫는다. 점포는 제휴 장소에서 제휴 값(시간 규칙, `venue_qr`, 혜택)으로 연다. 제휴 장소는 다른 호스트도 계속 쓴다 |
| `admin_unlink_store(p_operator, p_user_id)` | `INVALID_INPUT` → `STORE_NOT_FOUND` → `STORE_NOT_LINKED` | `{ ok }`. 연결을 지우고 자기 장소를 다시 연다. 이미 연 제휴 장소 모임은 그대로 |

**배지(D-21j):** 연결된 점포 계정은 `is_trust_verified`가 `true`이고 `slot_roster.store_partner`가 `true`다. 앱은 그 계정이 호스트인 모든 모임에 "Partner store"(`badges.trust.store`)를 보이고 "Account not verified"는 보이지 않는다(`hostTrustKinds`, `src/lib/trust/kinds.ts`).

**앱 계층:** `/admin/stores`(점포 목록: 이름, 유형, 지역, 연결된 제휴 장소, 전환일. 연결 안 된 점포 먼저, 최대 200개) → `/admin/stores/[user_id]`(계정, 주소, 점포 링크, 연결 상태. 연결: 활성이고 다른 점포에 연결되지 않은 제휴 장소 중 고른다. 해제: 확인 칸 필수). Server Action `linkStoreAction` `unlinkStoreAction` → `runOperatorAction`. 감사: `store.link`(대상 `user`, detail `{ venue_id }`), `store.unlink`(대상 `user`). 점포 이름·주소는 감사 로그에 넣지 않는다. `src/lib/admin/stores.ts`. 사용자 쪽: Me "Store hosting" 카드에 연결된 장소 줄, 개설 "Your store" 탭에 연결된 제휴 장소(04 S5·S6).

## 4. 오류 코드 총괄

| code | 발생 RPC | 의미 | 부가 필드 | 사용자 처리 |
|---|---|---|---|---|
| `AUTH_REQUIRED` | 사용자 RPC 대부분 | 로그인 필요 | | 로그인 시트 (의도 보존) |
| `PROFILE_INCOMPLETE` | `create_slot` `join_slot` `request_venue_slot` | 온보딩 미완료 또는 정지 | | 온보딩 시트. 이미 온보딩한 사용자(정지)면 일반 안내 `errors.accountRestricted`(3.12) |
| `CONSENT_REQUIRED` | `complete_onboarding` `accept_legal` `upsert_social_link` | 필수 동의 누락 | | 체크 요청 |
| `TERMS_UPDATED` | `create_slot` `join_slot` `request_venue_slot` | 동의한 약관 버전이 현재와 다름(2.1a) | | 약관 동의 시트(의도 보존). 장소 요청은 문구 |
| `ALREADY_ONBOARDED` | `complete_onboarding` | 이미 완료 | | 무시하고 진행 |
| `ADULT_REQUIRED` | `create_slot` `join_slot` | 성인 확인 필요 | | 확인 안내 |
| `CATEGORY_DISABLED` | `create_slot` | 아직 열리지 않은 카테고리 | | 오류 문구 |
| `HOST_VERIFICATION_REQUIRED` | `create_slot` `request_venue_slot` | SNS 주소도 본인 인증도 없음(D-21) | | 호스트 자격 게이트(계정 입력 안내) |
| `VENUE_INVALID` | `create_slot` | 장소 불일치 | | 장소 재선택 |
| `VENUE_NOT_PARTNER` | `create_slot` | 제휴 장소가 필요한 모임인데 비제휴 장소이며, 해당 카테고리가 비제휴를 허용하지 않음 | | 장소 재선택 |
| `WOMEN_ONLY_HOST_REQUIRED` | `create_slot` | 여성 호스트만 개설 가능 | | 토글 해제 안내 |
| `START_TOO_SOON` | `create_slot` | 시작이 너무 빠름 | `min_lead_hours` | 시간 재선택 (최소 여유 시간 표시) |
| `START_TOO_FAR` | `create_slot` `request_venue_slot` | 너무 먼 미래 | `max_lead_hours` | 시간 재선택 (최대 일수 표시) |
| `END_TOO_LATE` | `create_slot` | 종료 상한 초과 | `latest_end_local` | 시간 재선택 (`latest_end_local` 표시) |
| `VENUE_APPROVAL_REQUIRED` | `create_slot` | 비제휴 장소인데 승인된 요청도 점포의 상시 허용도 없음 | | 장소 요청 화면으로 안내 |
| `APPROVAL_OUT_OF_RANGE` | `create_slot` | 승인된 시간대·최대 인원을 벗어남 | `party_max`, 승인 요청이 있으면 `approved_start` `approved_end`(상시 허용은 `party_max`만) | 승인 범위를 안내하고 수정 |
| `VENUE_BUSY` | `create_slot` | 장소 수용량 초과 | | 시간·장소 재선택 |
| `TIME_CONFLICT` | `create_slot` `join_slot` | 내 일정과 시간 겹침 | `conflict_slot_id`, `conflict_late_cancel` (`join_slot`, 교체 전) | 교체 확인 대화상자 / 시간 재선택 |
| `MULTIPLE_CONFLICTS` | `join_slot` | 겹치는 일정이 2개 이상 | | 먼저 일정을 정리하도록 안내 |
| `HOST_CANNOT_SWAP` | `join_slot` | 호스트인 일정은 교체 불가 | | 먼저 취소하도록 안내 |
| `ALREADY_CHECKED_IN_ELSEWHERE` | `join_slot` | 겹치는 일정에 이미 체크인 | | 안내 문구 |
| `WOMEN_ONLY` | `join_slot` | 여성 전용 | | 안내 문구 |
| `NOT_AVAILABLE` | `join_slot` | 차단 관계 등(사유 비노출) | | 일반 문구 |
| `SLOT_NOT_FOUND` | `join_slot` `leave_slot` `admin_cancel_slot` | 모임 없음 | | 피드로 이동(운영자 화면은 오류 표시) |
| `SLOT_CLOSED` | `join_slot` `admin_cancel_slot` | 시작했거나 종료·취소(강제 취소는 종료·취소·완료) | | 피드로 이동(운영자 화면은 오류 표시, 새로고침) |
| `SLOT_FULL` | `join_slot` | 정원 마감 | | 다른 모임 안내 |
| `ALREADY_JOINED` | `join_slot` | 이미 참여 중 | | 상세 새로고침 |
| `NOT_JOINED` | `leave_slot` `perform_check_in` | 참여 중이 아니거나 체크인 후 취소 시도 | | 상태 새로고침 |
| `UNSUPPORTED_PLATFORM` | `upsert_social_link` `request_social_verification` | 미지원 플랫폼(수동 인증은 공개 프로필이 없는 플랫폼 포함) | | 플랫폼 재선택 |
| `INVALID_HANDLE` | `upsert_social_link` | 계정 ID 형식 오류 | | 입력 옆 문구 |
| `NO_SOCIAL_LINK` | `set_social_sharing` | 연결된 SNS 없음 | | SNS 추가 유도 |
| `NOT_JOINED_OR_STARTED` | `set_social_sharing` | 참가 중이 아니거나 시작 후 공개 켜기 | | 안내 문구 |
| `HOST_ONLY` | `issue_checkin_code` | 호스트만 가능 | | 안내 문구 |
| `OUT_OF_WINDOW` | `issue_checkin_code` `perform_check_in` | 체크인 창 밖 | | 창 시간 안내 |
| `SLOT_NOT_CONFIRMED` | `perform_check_in` | 확정 전 | | 확정 후 가능 안내 |
| `ALREADY_CHECKED_IN` | `perform_check_in` | 이미 체크인 | | 성공 화면으로 |
| `INVALID_CODE` | `check_in_with_code` | 코드 오류·만료 | | 재입력 / 새 코드 요청 |
| `ALREADY_REDEEMED_OR_INVALID` | `redeem_benefit` | 사용 완료 또는 무효(앱 계층은 내 미사용 발급 행이 없을 때도) | | 안내 문구 |
| `INVALID_METHOD` | `mark_social_verified` | 잘못된 인증 방식 | | 서버 로그 |
| `LINK_NOT_FOUND` | `mark_social_verified` `request_social_verification` `verify_social_oauth` | 연결 없음 | | 서버 로그 / 계정 추가 안내 |
| `ALREADY_VERIFIED` | `request_social_verification` `verify_social_oauth` | 이미 인증된 계정 | | 오류 문구(새로고침) / OAuth는 인증됨으로 안내 |
| `ACCOUNT_MISMATCH` | `verify_social_oauth` | 제공자에 로그인한 계정이 저장된 계정 ID와 다름 | | 신뢰 인증 화면 안내(`trust.oauthResult.mismatch`) |
| `INVALID_STORE_URL` | `save_store_host` | 점포 주소가 허용 형식이 아님(http, 단축 URL, IP 등) | | 주소 입력 옆 문구 |
| `NOT_STORE_HOST` | `remove_store_host` | 점포 호스트가 아님 | | 오류 문구(새로고침) |
| `STORE_HAS_TABLES` | `remove_store_host` `admin_link_store` | 점포에 열린 예정 모임이 있음 | | 해제 시트 안내 / 운영자 화면 오류 표시 |
| `STORE_NOT_FOUND` `STORE_ALREADY_LINKED` `STORE_NOT_LINKED` `VENUE_ALREADY_LINKED` | `admin_link_store` `admin_unlink_store` | 점포 호스트 아님 / 이미 다른 장소에 연결됨 / 연결되지 않음 / 장소에 다른 점포가 연결됨(3.21) | | 운영자 화면 오류 표시, 새로고침 |
| `CODE_EXPIRED` | `submit_social_verification` `admin_resolve_social_verification` | 코드 유효 기간(7일) 지남 | | 새 코드 받기 안내 |
| `LINK_CHANGED` | `submit_social_verification` `admin_resolve_social_verification` | 요청 후 계정 ID가 바뀜 | | 새 ID로 다시 요청 안내 |
| `NON_PARTNER_NOT_ALLOWED` | `request_venue_slot` | 이 카테고리는 비제휴 장소를 허용하지 않음 | | 제휴 장소 선택 안내 |
| `FREE_VENUE_NOT_ALLOWED` | `create_free_venue_slot` | 이 카테고리는 장소 직접 입력을 허용하지 않음(2.2a) | | 2단계, 목록에서 장소 선택 안내 |
| `REQUEST_TOO_SOON` | `request_venue_slot` | 요청 마감(시작 24시간 전) 이후 | `min_lead_hours` | 다른 시간 선택 |
| `TOO_MANY_REQUESTS` | `request_venue_slot` | 처리 중이거나 미사용 승인인 요청이 이미 2건 | | 기존 요청 정리 안내 |
| `INVALID_INPUT` | `complete_onboarding`(표시 이름) `request_venue_slot` `create_free_venue_slot`(2단계) `hit_rate_limit` 운영자 RPC(3.6, 3.11~3.15, 3.17) `start_identity_verification` `record_identity_decision` | 입력값 범위·길이 오류 | | 입력 옆 문구 |
| `REQUEST_NOT_FOUND` | `cancel_venue_request` `resolve_venue_request` `submit_social_verification` `admin_resolve_social_verification` `record_identity_decision`(모르는 본인 인증 세션: 웹훅은 200으로 버림) | 요청 없음 | | 목록 새로고침 |
| `REQUEST_NOT_CANCELLABLE` | `cancel_venue_request` | 이미 사용·종료·취소된 요청 | | 상태 새로고침 |
| `REQUEST_NOT_OPEN` | `resolve_venue_request` `set_venue_request_contacting` `submit_social_verification` `admin_resolve_social_verification` | 이미 처리된 요청(다른 운영자가 먼저 처리) | | 운영자 화면 새로고침 |
| `INVALID_DECISION` `INVALID_REASON` `INVALID_WINDOW` | `resolve_venue_request` `admin_resolve_social_verification`(`WINDOW` 제외) | 운영자 입력 오류 | | 운영자 화면 오류 표시 |
| `REPORT_NOT_FOUND` `REPORT_STALE` `INVALID_TRANSITION` | `admin_set_report_status` | 신고 없음 / 그사이 다른 운영자가 바꿈 / 허용되지 않는 전이 | `status`(STALE) | 운영자 화면 오류 표시, 새로고침 |
| `CANNOT_SUSPEND_SELF` `USER_NOT_FOUND` `ALREADY_SUSPENDED` `NOT_SUSPENDED` `ACCOUNT_DELETED` | `admin_set_user_suspension` | 자기 자신 / 사용자 없음 / 이미 정지 / 정지 아님 / 탈퇴한 계정 | | 운영자 화면 오류 표시, 새로고침 |
| `ACCOUNT_SUSPENDED` | `delete_account` `start_identity_verification` | 정지된 계정의 탈퇴(3.18)·본인 인증 시작(3.20) | | 탈퇴 시트에 문구 + 고객지원 링크(`SUPPORT_EMAIL`이 있을 때) |
| `VENUE_NOT_FOUND` `BENEFIT_NOT_FOUND` | `admin_save_venue` `admin_rotate_venue_qr` `admin_set_staff_pin` `admin_save_benefit` `admin_save_curated_venue` `admin_replace_walk_times` `admin_link_store`(`VENUE_NOT_FOUND`) | 제휴(또는 비제휴) 장소 없음 / 그 장소의 혜택 없음 | | 운영자 화면 오류 표시, 새로고침 |
| `HOTEL_NOT_FOUND` | `admin_save_hotel` `admin_rotate_hotel_code` `admin_replace_walk_times` | 숙소 없음 | | 운영자 화면 오류 표시, 새로고침 |
| `NOT_OPERATOR` | `log_admin_action` `admin_set_report_status` `admin_set_user_suspension` `admin_cancel_slot` `admin_save_venue` `admin_rotate_venue_qr` `admin_set_staff_pin` `admin_save_benefit` `admin_save_hotel` `admin_rotate_hotel_code` `admin_replace_walk_times` `resolve_venue_request` `set_venue_request_contacting` `admin_save_curated_venue` `admin_resolve_social_verification` `admin_link_store` `admin_unlink_store` | 활성 운영자가 아님(회수 등) | | 운영자 화면 오류 표시, 서버 로그 |
| `CHECKIN_METHOD_MISMATCH` | `issue_checkin_code` `check_in_with_code` | 슬롯의 체크인 방식이 코드 방식이 아님(QR 방식 슬롯) | | QR 체크인 안내 |
| `RATE_LIMITED` | (앱 계층) | 시도 횟수 초과 | | 대기 안내 |
| `REVIEW_CLOSED` | `submit_review` | 평가 기간이 아님(종료 전, 종료 후 7일 지남, 취소된 모임) | | 오류 문구 |
| `ALREADY_REVIEWED` | `submit_review` | 이미 평가한 사람이 포함됨 | | 오류 문구(새로고침 안내) |
| `INVALID_QR` `VENUE_MISMATCH` `USE_HOST_CODE` | (앱 계층, QR 체크인 Route Handler) | 서명 오류 / 다른 장소의 QR / 코드 방식 모임 | | 다시 스캔 / 코드 체크인 안내 |

```ts
export type RpcErrorCode =
  | 'AUTH_REQUIRED' | 'PROFILE_INCOMPLETE' | 'CONSENT_REQUIRED' | 'ALREADY_ONBOARDED' | 'TERMS_UPDATED'
  | 'ADULT_REQUIRED' | 'CATEGORY_DISABLED' | 'HOST_VERIFICATION_REQUIRED'
  | 'VENUE_INVALID' | 'VENUE_NOT_PARTNER' | 'VENUE_APPROVAL_REQUIRED' | 'APPROVAL_OUT_OF_RANGE'
  | 'WOMEN_ONLY_HOST_REQUIRED' | 'START_TOO_SOON' | 'START_TOO_FAR' | 'END_TOO_LATE' | 'VENUE_BUSY'
  | 'TIME_CONFLICT' | 'MULTIPLE_CONFLICTS' | 'HOST_CANNOT_SWAP' | 'ALREADY_CHECKED_IN_ELSEWHERE'
  | 'WOMEN_ONLY' | 'NOT_AVAILABLE' | 'SLOT_NOT_FOUND' | 'SLOT_CLOSED' | 'SLOT_FULL' | 'ALREADY_JOINED'
  | 'NOT_JOINED' | 'UNSUPPORTED_PLATFORM' | 'INVALID_HANDLE' | 'NO_SOCIAL_LINK' | 'NOT_JOINED_OR_STARTED'
  | 'HOST_ONLY' | 'OUT_OF_WINDOW' | 'SLOT_NOT_CONFIRMED' | 'ALREADY_CHECKED_IN' | 'INVALID_CODE'
  | 'CHECKIN_METHOD_MISMATCH' | 'ALREADY_REDEEMED_OR_INVALID' | 'INVALID_METHOD' | 'LINK_NOT_FOUND'
  | 'NON_PARTNER_NOT_ALLOWED' | 'REQUEST_TOO_SOON' | 'TOO_MANY_REQUESTS' | 'INVALID_INPUT'
  | 'REQUEST_NOT_FOUND' | 'REQUEST_NOT_CANCELLABLE' | 'REQUEST_NOT_OPEN'
  | 'INVALID_DECISION' | 'INVALID_REASON' | 'INVALID_WINDOW'
  | 'RATE_LIMITED' | 'REVIEW_CLOSED' | 'ALREADY_REVIEWED' | 'NOT_OPERATOR'
  | 'REPORT_NOT_FOUND' | 'REPORT_STALE' | 'INVALID_TRANSITION'
  | 'CANNOT_SUSPEND_SELF' | 'USER_NOT_FOUND' | 'ALREADY_SUSPENDED' | 'NOT_SUSPENDED' | 'ACCOUNT_SUSPENDED' | 'ACCOUNT_DELETED'
  | 'VENUE_NOT_FOUND' | 'BENEFIT_NOT_FOUND' | 'HOTEL_NOT_FOUND'
  | 'ALREADY_VERIFIED' | 'CODE_EXPIRED' | 'LINK_CHANGED' | 'ACCOUNT_MISMATCH'
  | 'INVALID_STORE_URL' | 'NOT_STORE_HOST' | 'STORE_HAS_TABLES'
  | 'STORE_NOT_FOUND' | 'STORE_ALREADY_LINKED' | 'VENUE_ALREADY_LINKED' | 'STORE_NOT_LINKED'
  | 'FREE_VENUE_NOT_ALLOWED';
```

운영자 전용 코드(`INVALID_DECISION` `INVALID_REASON` `INVALID_WINDOW` `REQUEST_NOT_OPEN` `INVALID_METHOD` `LINK_NOT_FOUND` `NOT_OPERATOR` `REPORT_NOT_FOUND` `REPORT_STALE` `INVALID_TRANSITION` `CANNOT_SUSPEND_SELF` `USER_NOT_FOUND` `ALREADY_SUSPENDED` `NOT_SUSPENDED` `VENUE_NOT_FOUND` `BENEFIT_NOT_FOUND` `HOTEL_NOT_FOUND` `STORE_NOT_FOUND` `STORE_ALREADY_LINKED` `VENUE_ALREADY_LINKED` `STORE_NOT_LINKED`)도 `errors.rpc.<CODE>` 문구가 있다(JT-801, I-12 해소). 운영자 Action은 여기에 앱 코드 `FORBIDDEN`(`admin.errors.FORBIDDEN`)과 `SYSTEM`을 더한다.

## 5. 응답 형태 요약 (TypeScript)

```ts
type CompleteOnboarding = RpcResult<{}>;
type CreateSlot         = RpcResult<{ slot_id: string }>;
type JoinSlot           = RpcResult<{ slot_id: string; swapped: boolean; swap_late_cancel: boolean }>; // TIME_CONFLICT는 conflict_slot_id, conflict_late_cancel 포함
type LeaveSlot          = RpcResult<{ late_cancel?: boolean; slot_cancelled?: true }>;
type UpsertSocialLink   = RpcResult<{}>;
type RemoveSocialLink   = RpcResult<{}>;
type SetSocialSharing   = RpcResult<{}>;
type IssueCheckinCode   = RpcResult<{ code: string }>;
type CheckInWithCode    = RpcResult<{ checked_in_count: number }>;
type PerformCheckIn     = RpcResult<{ checked_in_count: number }>;             // 서버 전용
type RedeemBenefit      = RpcResult<{}>;                                       // 서버 전용
type MarkSocialVerified = RpcResult<{}>;                                       // 서버 전용

type RequestVenueSlot   = RpcResult<{ request_id: string }>;            // REQUEST_TOO_SOON: min_lead_hours, START_TOO_FAR: max_lead_hours 포함
type CancelVenueRequest = RpcResult<{}>;
type ResolveVenueRequest = RpcResult<{}>;                              // 서버 전용
type SetVenueRequestContacting = RpcResult<{}>;                        // 서버 전용
// create_slot의 START_TOO_SOON / START_TOO_FAR 오류는 min_lead_hours / max_lead_hours 필드를 포함한다

// get_slot_social_links: 배열을 그대로 반환
type SlotSocialLink = {
  out_user_id: string;
  out_role: 'host' | 'guest';
  out_platform: 'instagram' | 'facebook' | 'x' | 'threads' | 'tiktok' | 'line' | 'kakaotalk' | 'wechat';
  out_handle: string;
  out_verification: 'unverified' | 'verified_oauth' | 'verified_manual';
};

type SubmitReview = RpcResult<{ count: number }>;   // JT-604

// list_my_review_targets: 배열을 그대로 반환 (JT-604)
type MyReviewTarget = { out_slot_id: string; out_user_id: string; out_first_name: string | null; out_role: 'host' | 'guest' };

// list_my_blocks: 배열을 그대로 반환 (JT-603)
type MyBlock = {
  out_user_id: string;
  out_first_name: string | null;
  out_blocked_at: string;
};
```

## 6. 내부 함수 (클라이언트에서 호출하지 않음)

| 함수 | 역할 |
|---|---|
| `refresh_slot_status(slot_id)` | 슬롯을 잠그고 활성 참가 수로 `joined_count`와 `status`를 갱신, 확정/확정 해제 알림 생성. 클라이언트 실행 권한 없음 |
| `participants_sync_checked_in_count()` | 트리거 함수(JT-406). 참가 상태가 `checked_in`으로 바뀌거나 벗어나면 그 모임의 `slots.checked_in_count`를 다시 센다. 클라이언트 실행 권한 없음 |
| `is_trust_verified(user_id)` | 인증된 SNS 연결, 본인 인증, 또는 제휴 장소에 연결된 점포(D-21j, 3.21)가 있으면 `true`. 클라이언트 실행 권한 없음 |
| `slot_maintenance()` | 5분 주기 크론(`jt-slot-maintenance`, 3.9). 자동 취소(`confirm_deadline` 기준, 참가자도 `cancelled` + `slot_auto_cancelled` 알림) → 호스트가 체크인하지 않은 `host_code` 모임의 `joined` 게스트는 패널티 없는 `cancelled`(D-9 G12) → 노쇼(매너 점수 −`no_show_penalty()`, 그 호스트 포함) → 완료 → 장소 요청 만료(`venue_request_expired` 알림) → 리마인더 순서로 처리. 리마인더(I-7): `confirmed`/`full` 모임의 `joined` 참가자에게 시작 `reminder_lead()`(2시간) 전부터 시작 전까지 `reminder`(payload `{ slot_id }`)를 한 번. 늦게 확정·합류해도 시작 전이면 다음 실행(최대 5분 뒤)에 보낸다. 같은 사람·같은 모임에는 한 번만(부분 유니크 인덱스 `notifications_reminder_once`), 이미 보낸 리마인더는 지우지 않는다. 다시 실행해도 같은 처리·알림이 반복되지 않는다 |
| `reminder_lead()` | 리마인더를 보내기 시작하는 시점(2시간). 서버 전용 |
| `late_cancel_penalty()` | 늦은 취소 매너 점수 차감값(0.5, G11·D-20 확정). `leave_slot`과 교체가 같이 쓴다. 클라이언트 실행 권한 없음 |
| `no_show_penalty()` | 노쇼 매너 점수 차감값(1.0, G11·D-20 확정). `slot_maintenance`가 쓴다. 클라이언트 실행 권한 없음 |
| `promote_next_host(slot_id)` | 호스트 승계(D-9 G21). 남은 게스트(`joined`·`checked_in`) 중 가장 먼저 합류한 사람을 호스트로 올리고 `host_promoted` 알림, 새 호스트 id(없으면 NULL). `leave_slot`·정지·탈퇴가 쓴다. 클라이언트 실행 권한 없음 |
| `legal_version()` | 현재 약관·처리방침 버전(2.1a). 누구나 실행 |
| `legal_consent_outdated(user_id)` | 온보딩을 마쳤고 정지되지 않았는데 동의한 버전이 현재와 다르면 `true`. 서버 전용 |
| `users_purge_identity_sessions()` | 탈퇴(`deleted_at`이 채워짐) 트리거. 그 사람의 `identity_verification_sessions`를 지운다(3.20). 클라이언트 실행 권한 없음 |
| `oauth_verification_platforms()` | OAuth로 인증하는 플랫폼(D-6: `x`, 3.19). 클라이언트 실행 권한 없음 |
| `admin_set_user_suspension_core` | 탈퇴 확인 전의 정지·해제 본체(3.12). 어떤 역할도 직접 실행할 수 없다 |
| `join_slot_core` `create_slot_core` `request_venue_slot_core` | 약관 확인 전의 원래 합류·개설·장소 요청 본체. 같은 이름의 바깥 함수가 `TERMS_UPDATED`를 확인한 뒤 부른다. 어떤 역할도 직접 실행할 수 없다(service role 포함) |
| `cron_health()` | 크론 감시(JT-901, 3.9). service role만 실행 |
| `review_window()` / `review_manner_delta(rating)` | 리뷰 기한(종료 후 7일)과 별점별 매너 점수 가감값(JT-604, G11·D-20 확정). 클라이언트 실행 권한 없음 |
| `email_notification_types()` / `notifications_set_email_state()` | 이메일 대상 알림 종류와, 알림을 넣을 때 발송 상태를 정하는 트리거(JT-605). 클라이언트 실행 권한 없음 |
| `handle_new_user()` | `auth.users` 가입 트리거. `users` 행을 만든다(이메일·이름이 없어도 실패하지 않음) |

## 7. 읽기 API (RPC가 아닌 직접 조회)

RLS가 허용하는 범위에서만 조회한다. 쓰기는 이 목록에 없는 한 금지다.

| 용도 | 조회 | 비고 |
|---|---|---|
| 피드 | `slots`에서 `status in ('open','confirmed','full')`, `start_time > now()`, `start_time` 오름차순. `venues`·`activity_categories`를 포함 조회, 참가자는 `slot_roster`, 도보 시간·혜택은 아래 행 | 카테고리 `enabled`로 필터. 비로그인 가능. 필터는 주소 매개변수 `?group=&cat=&date=today|tomorrow|week&women=1&partner=1&area=<code>|all`(`src/lib/feed/`). 지역 기본값은 숙소·지역 컨텍스트. 지역 필터는 장소 행 기준이라 읽을 수 없는 장소(G19)의 모임은 지역을 고르면 빠진다. 최종 정렬(같은 시각이면 full 뒤로 → 채운 비율 높은 순)은 앱 서버에서 한다 |
| 모임 상세 | `slots` (`id`로 조회) + `venues`·`activity_categories` 포함, 참가자는 `slot_roster`, 도보 시간·혜택은 아래 행 | RLS(`slots_read`)로 취소·완료 모임은 호스트·참가자만 본다. 비로그인 가능(`src/lib/slot/detail.ts`). 직접 입력 장소의 주소는 로그인 사용자만 `get_slot_place_address`(2.2b)로 읽는다 |
| 참가자 구성 | `slot_roster` 뷰 (`slot_id`로 조회) | first name, 국적, 연령대, 성별, 방문 횟수, `sns_verified`, `id_verified`, `shares_social`, `store_partner`(제휴 점포, JT-312b). **`users`를 직접 조회하지 않는다**. 행은 그 모임을 볼 수 있을 때만 나온다(`slots_read`와 같은 범위, 03 3.1) |
| 호텔 QR 진입 | `hotels` (`active`, `qr_code`로 조회), `areas` (`enabled`) | `/?h=<code>`를 proxy가 `/api/entry`로 넘긴다. 사용자 세션 클라이언트로 조회하고, 로그인 사용자는 본인 `users.current_hotel_id`를 갱신한다. 숙소·지역 컨텍스트는 `jt_ctx` 쿠키(표시용, 권한 판단에 쓰지 않음) |
| 도보 시간 | `venue_walk_times` (`hotel_id`, `venue_id`) | 피드는 숙소별 전체를 서버 캐시(시간 단위)로 읽는다(JT-905, 아래 캐시 행) |
| 장소 혜택 | `venue_benefits` (활성) | 문구는 JSONB 다국어 |
| 피드 마스터 데이터 캐시 (JT-905) | `areas`(켜진 지역), `hotels`(활성 숙소의 이름·지역), `venue_walk_times`(숙소별) | `src/lib/master/cache.ts`. 쿠키 없는 anon 클라이언트(`src/lib/supabase/public.ts`)로 읽어 `"use cache"`로 서버에 둔다: 지역·숙소 `minutes`, 도보 시간 `hours`, 태그 `master:areas` `master:hotels` `master:walk`. 비로그인과 같은 RLS라 사용자별 차이가 없는 값만 둔다. 실패는 캐시하지 않는다. **캐시하지 않는 것:** 모임 목록·좌석 수(실시간, 차단·권한), 카테고리 `enabled`(운영 스위치라 바로 반영), 장소 혜택(유효 기간) |
| 내 장소 요청 | `venue_requests` (본인 행) | 상태, 승인된 장소·시간대·최대 인원, 사용 여부. 쓰기는 RPC만. My 카드(JT-702, `src/lib/venue-request/mine.ts`): 진행 중 + 끝난 지 14일 이내, 최대 10개. 승인 장소 이름은 `venues`, 거절 대안은 제휴 `venues`에서 읽는다. 취소는 `cancel_venue_request`(Server Action) |
| 카드 표시 필드 | `slots`의 `venue_source`(`partner`/`curated`/`store`/`user_added`), `checkin_method`, `confirm_deadline`, `approval_id` | 장소 배지와 체크인 안내에 사용. 장소가 `approved`가 아니면 `venues`를 읽을 수 없다(G19) |
| 내 일정 | `participants` (본인 행) + 슬롯 포함 조회 | 지난 모임도 조회 가능(참가자는 슬롯 열람 허용) |
| 내 혜택 | `benefit_redemptions` (본인 참가 행 기준) | 체크인 성공 화면(JT-406, `src/lib/check-in/load.ts` `loadMyBenefits`): 장소의 `venue_benefits`(활성) + 내 발급 행 → locked/active/used |
| 내 인증 | `social_links`, `identity_verifications`, `social_verification_requests` (본인 행) | 수동 인증 요청은 최근 50건(`src/lib/trust/load.ts`). 계정마다 같은 계정 ID로 만든 가장 최근 요청으로 상태(코드 대기, 확인 중, 거절 사유, 만료)를 정한다 |
| 알림 | `notifications` (본인), `read_at`만 갱신 | 알림 센터(JT-601, `src/lib/notifications/`): 최근 50개 + 문구용 `slots`·`venues`·`venue_requests` 조회. 읽음은 `read_at IS NULL`인 본인 행만 갱신 |
| 프로필 | `users` (본인 행), `display_name` `avatar_url` `languages` `current_hotel_id` `email_notifications` `locale`만 수정 | `gender` `nationality` `age_group` `deleted_at`은 수정 불가. `email_notifications`(기본 켜짐)와 `locale`(`en` `ko` `ja` `zh`, 이메일 언어)은 Server Action(`src/lib/profile/`)이 쓴다. 언어는 로그인 직후와 언어를 바꿀 때 저장한다(JT-605). Me 화면(JT-505)의 `display_name`·`languages`도 같은 Server Action이 한 칸씩 update한다. `display_name`은 앞뒤 공백 없이 1~30자, 제어 문자 없음(CHECK `users_display_name_valid`, 위반 23514는 입력 오류로 안내). 가입 시 이름은 `normalize_display_name()`으로 정리하고 없으면 `Traveler`. `languages`는 온보딩 칩 값 1개 이상, 중복 없음 |
| 신고 | `reports` INSERT (본인 `reporter_id`) | 사유는 CHECK 제약 값. 클라이언트가 넣을 수 있는 칸은 `reporter_id` `target_user_id` `slot_id` `reason` `detail`뿐이고(칸 단위 GRANT, JT-602) `status`는 항상 `new`. `detail`은 500자 이하. 화면은 Server Action(`src/lib/report/`)이 사용자 세션으로 넣는다. 신고자는 본인 신고의 처리 칸(`handled_by` `handled_at` `resolution_note`)을 읽을 수 없다(칸 단위 SELECT, JT-802) |
| 신고 큐 (JT-802) | `reports` + 신고자·대상 `users.display_name` `deleted_at` + `slots`(제목·시작·상태) | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.11) |
| 모임 관리 (JT-804) | `slots` + `activity_categories`(이름) + `venues`(이름) + `participants`(모든 상태) + 참가자·호스트 `users.display_name` `deleted_at` + `slot_cancellations` + 그 모임의 `reports` | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.13). 참가자는 표시 이름·역할·상태만 |
| 제휴 장소 관리 (JT-807) | `venues`(제휴만) + `areas` + `venue_benefits`(전부) + `benefit_redemptions`(혜택별 발급·사용 수) + 끝나지 않은 `slots` 수 + `venue_secrets`(PIN 설정 여부만, QR 키는 서명에만) | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.14). 비밀 값은 화면으로 보내지 않는다 |
| 숙소 관리 (JT-809, JT-808) | `hotels`(숨긴 숙소 포함) + `areas` + `venue_walk_times`(숙소별 개수, 상세에서는 행과 장소 이름) + 양식용 같은 지역 `venues` + `users`(`current_hotel_id`별 개수만) | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.15). 로비 코드는 공개 값이라 화면에 보인다 |
| 사용자 관리 (JT-803) | `users`(`display_name` `created_at` `is_onboarded` `is_suspended` `deleted_at`) + `reports` 건수 + 본인 `joined` 참가의 예정 `slots` + `user_suspensions` | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.12). 이메일·국적 등은 읽지 않고, 이름·이메일 검색은 두지 않는다(id로만 연다) |
| 정지 여부 (JT-803) | `users.is_suspended` (본인 행) | 개설·장소 요청 화면 진입 판단(`loadHostAccess`)이 읽는다. 사유는 읽을 수 없다 |
| 리뷰 | `reviews` (본인이 쓴 행만 SELECT) | 받은 사람은 개별 리뷰를 읽을 수 없다(정책 `reviews_select_reviewer`, JT-604). 쓰기는 `submit_review`만 |
| 차단 | `blocks` INSERT/DELETE (본인 `blocker_id`) | 나 자신은 CHECK 제약으로 막힌다. 화면은 Server Action(`src/lib/block/`)이 사용자 세션으로 쓴다. 이미 차단했으면(중복 키) 성공으로 본다. 목록은 `list_my_blocks`(2.8a). 합류 차단은 `join_slot`의 `NOT_AVAILABLE`, SNS 열람 제외는 `get_slot_social_links`가 한다(01 BR-10) |
| SNS 인증 요청 (JT-806) | `social_verification_requests`(코드만 받은 `issued` 제외) + 요청자·처리자 `users.display_name` | 운영자 화면에서만, 가드를 통과한 뒤 service role로 읽는다(3.16). 프로필 주소는 앱이 만든다 |
| 운영 기록 (JT-801) | `admin_audit_log` 최근 50건 + 운영자 `users.display_name` | 운영자 화면(`/admin`)에서만, 가드를 통과한 뒤 service role로 읽는다(`src/lib/admin/audit.ts`). 클라이언트는 읽을 수 없다 |
| 실시간 | `slots`(좌석 수·상태·체크인 인원 `checked_in_count`), `notifications` 구독 | `participants`는 RLS상 타인 행이 보이지 않으므로 구독하지 않는다 |

## 8. 변경 규칙

- RPC를 추가·변경하면 **같은 변경에서** 이 문서의 해당 절, 4절 오류 코드 표, `lib/rpc/` 타입, `04-screens.md`의 사용자 문구를 함께 갱신한다.
- 오류 코드를 추가하면 `RpcErrorCode`와 `messages/*.json`(`errors.rpc.<CODE>`)에 en·ko 문구를 같이 넣는다.
- 인자를 추가할 때는 기존 호출이 깨지지 않도록 **기본값을 둔다**.
