# 01. 도메인 규칙 · 상태 전이

> 기준: `jointable_v2_2_schema.sql`. 이 문서와 SQL이 다르면 **SQL이 사실**이며, 차이를 발견하면 구현 전에 질문한다.
> RPC 입출력은 `02-rpc-contract.md`, 권한은 `03-permissions.md`를 본다.

## 1. 상태값 한눈에 보기

| 대상 | 컬럼 | 값 |
|---|---|---|
| 모임 | `slots.status` | `open`(최소 인원 미달) `confirmed`(최소 인원 이상, 자리 남음) `full`(정원) `completed` `cancelled` |
| 참가 | `participants.status` | `joined` `checked_in` `cancelled` `no_show` |
| 참가 역할 | `participants.role` | `host` `guest` |
| SNS 연결 | `social_links.verification` | `unverified` `verified_oauth` `verified_manual` |
| 혜택 | `benefit_redemptions` | 발급됨(`redeemed_at IS NULL`) → 사용됨(`redeemed_at` 기록) |
| 사용자 | `users.is_onboarded`, `is_suspended` | 가입 직후 `is_onboarded=false` → 온보딩 완료 후 `true` |
| 신고 | `reports.status` | `new` `reviewing` `resolved` `dismissed` |
| 장소 요청 | `venue_requests.status` | `new` `contacting` `approved`(미사용 또는 `used_slot_id` 기록됨) `rejected` `expired` `cancelled` |
| 체크인 방식 | `slots.checkin_method` | `venue_qr`(제휴 장소) `host_code`(그 외). **개설 시 슬롯에 확정** |
| 장소 출처 | `venues.source` | `partner` `curated`(운영자가 승인한 비제휴) `store`(점포 호스트의 자기 점포, `owner_user_id`, D-21b·JT-312) `user_added`(개인 호스트가 입력한 모임 하나용 장소, 주소는 `user_added_places`, D-21d·JT-313) |
| 장소 유형 | `venues.venue_type` | `restaurant` `bar` `hotel` `guesthouse`(JT-312) `palace` `museum` `trail_start` `concert_hall` `other`. 카테고리가 허용하는 유형은 `allowed_venue_types`(식사·주점은 음식점·주점·호텔·게스트하우스, D-21g) |

**활성 참가**란 `joined` 또는 `checked_in` 상태를 말한다. 정원, 시간 겹침, 차단 검사는 모두 활성 참가 기준이다.

## 2. 상태 전이도

### 2.1 모임 (`slots.status`)

```mermaid
stateDiagram-v2
  [*] --> open: create_slot (호스트 1명 참가, joined_count=1)
  open --> confirmed: 활성 참가 수 >= min
  open --> full: 활성 참가 수 >= max (min = max인 경우)
  confirmed --> full: 활성 참가 수 >= max
  full --> confirmed: 취소로 max 미만, min 이상
  confirmed --> open: 취소로 min 미만
  full --> open: 취소로 min 미만 (min = max인 경우)
  open --> cancelled: 호스트 혼자 남아 떠남 / confirm_deadline까지 min 미달(크론)
  confirmed --> completed: 종료 시각 경과(크론)
  full --> completed: 종료 시각 경과(크론)
  open --> cancelled: 운영자 강제 취소(S9)
  confirmed --> cancelled: 운영자 강제 취소(S9)
  full --> cancelled: 운영자 강제 취소(S9)
  completed --> [*]
  cancelled --> [*]
```

| # | 현재 | 이벤트 | 조건 | 다음 | 부작용 | 담당 |
|---|---|---|---|---|---|---|
| S1 | (없음) | 개설 | 검증 통과 | `open` | 호스트 참가 행 생성, `joined_count`=1, 필요 시 즉시 확정 상태 계산 | `create_slot` |
| S2 | `open` | 합류/교체로 인원 증가 | 활성 수 ≥ `min` | `confirmed` (또는 ≥ `max`면 `full`) | 참가자 전원에게 `slot_confirmed` 알림 | `refresh_slot_status` |
| S3 | `confirmed` | 합류 | 활성 수 ≥ `max` | `full` | 없음 | `refresh_slot_status` |
| S4 | `confirmed`/`full` | 취소·교체로 인원 감소 | 활성 수 < `min` | `open` | `joined` 참가자에게 `slot_unconfirmed` 알림 | `refresh_slot_status` |
| S5 | `full` | 취소로 인원 감소 | `min` ≤ 활성 수 < `max` | `confirmed` | 없음 | `refresh_slot_status` |
| S6 | `open` | 호스트가 떠나고 다른 참가자 없음 | | `cancelled` | `joined_count`=0 | `leave_slot` |
| S7 | `open` | `confirm_deadline` 도달(제휴 기본 시작 1시간 전, 비제휴 3시간 전) | 상태가 아직 `open` | `cancelled` | **참가자 `joined` → `cancelled`**, `slot_auto_cancelled` 알림 | `slot_maintenance` |
| S8 | `confirmed`/`full` | 종료 시각 경과 | | `completed` | (참가자 `no_show` 처리 후 전환) | `slot_maintenance` |
| S9 | `open`/`confirmed`/`full`(종료 전) | 운영자 강제 취소 | 사유 코드·메모 필수 | `cancelled` | **참가자 `joined` → `cancelled`**(시간대 점유 해제, 늦은 취소 아님), `checked_in`은 유지, 활성 참가자 전원에게 `slot_cancelled` 알림(사유 비노출) | `admin_cancel_slot`(JT-804, 02 3.13) |

- `cancelled`, `completed`에서는 어떤 전이도 일어나지 않는다. `refresh_slot_status`는 이 두 상태에서 즉시 반환한다.
- 상태 계산식: `활성 수 >= max → full`, `>= min → confirmed`, 그 외 `open`. 계산은 **항상 `refresh_slot_status`**가 한다. 앱이나 다른 함수가 `slots.status`, `joined_count`를 직접 쓰지 않는다.

### 2.2 참가 (`participants.status`)

```mermaid
stateDiagram-v2
  [*] --> joined: create_slot(host) / join_slot
  joined --> checked_in: perform_check_in
  joined --> cancelled: leave_slot / 교체(swap)로 이탈 / 슬롯 자동 취소
  cancelled --> joined: join_slot 재합류 (UPSERT)
  joined --> no_show: 종료 후 미체크인(크론)
  checked_in --> [*]
  no_show --> [*]
```

| # | 현재 | 이벤트 | 조건 | 다음 | 부작용 |
|---|---|---|---|---|---|
| P1 | (없음) | `create_slot` | | `joined` (role=host) | 호스트 행의 `share_social`은 항상 true(D-21, JT-311 트리거) |
| P2 | (없음) | `join_slot` | 모든 검증 통과 | `joined` (role=guest) | 슬롯 상태 재계산 |
| P3 | `cancelled` | `join_slot` (재합류) | 같은 슬롯, 모든 검증 통과 | `joined` | `role`은 `guest`로 초기화, `late_cancel`·`cancelled_at` 초기화 |
| P4 | `joined` | `leave_slot` | 상태가 `joined`일 때만 | `cancelled` | `late_cancel` 기록, 늦은 취소면 매너 점수 차감 |
| P5 | `joined` | 교체(`join_slot` swap) | 겹치는 일정이 정확히 1개, 호스트·체크인 아님 | `cancelled` | 겹치는 일정의 `cancel_deadline` 전이면 `late_cancel`=false, 뒤면 나가기와 같이 늦은 취소(`late_cancel`=true, 매너 점수 차감. D-9 G7) |
| P6 | `joined` | `perform_check_in` | 슬롯 `confirmed`/`full`, 체크인 창 안 | `checked_in` | `verified_visits` +1, 조건 충족 시 혜택 발급 |
| P7 | `joined` | 종료 후 크론 | 슬롯 `confirmed`/`full`, 종료 시각 경과 | `no_show` | 매너 점수 차감. 단 `host_code` 모임에서 호스트가 체크인하지 않았으면 게스트는 P7a |
| P7a | `joined`(게스트) | 종료 후 크론 | `host_code` 슬롯, 호스트 미체크인 | `cancelled` | `late_cancel`=false, 패널티 없음(체크인할 방법이 없었다, D-9 G12). 호스트는 P7대로 `no_show` |
| P8 | `joined` | 슬롯 자동 취소 | S7 | `cancelled` | `late_cancel`=false, 패널티 없음 |

- `checked_in` 이후에는 취소할 수 없다(`leave_slot`은 `NOT_JOINED`).
- 같은 슬롯의 `(slot_id, user_id)`는 유일하다. 재합류는 새 행이 아니라 기존 행의 복구이다.

### 2.3 SNS 연결 (`social_links.verification`)

```mermaid
stateDiagram-v2
  [*] --> unverified: upsert_social_link (동의 필수)
  unverified --> verified_oauth: verify_social_oauth (OAuth 콜백, 서버. 계정 ID 일치 시)
  unverified --> verified_manual: admin_resolve_social_verification (운영자 확인, 서버)
  verified_oauth --> unverified: 계정 ID 변경
  verified_manual --> unverified: 계정 ID 변경
  unverified --> [*]: remove_social_link
  verified_oauth --> [*]: remove_social_link
  verified_manual --> [*]: remove_social_link
```

- `unverified` 계정도 **호스트 자격이 된다**(D-21, JT-310, `can_host`). 인증 여부는 배지로만 구분한다: `verified_*`나 본인 인증이 있으면 "계정 인증"/"본인 인증", 없으면 "계정 미확인"(`is_trust_verified`, `slot_roster.sns_verified`·`id_verified`). 운영자가 제휴 장소에 연결한 점포 계정은 "제휴 점포" 배지를 받고 확인된 호스트로 센다(D-21j, JT-312b, `slot_roster.store_partner`).
- 연결을 모두 삭제하면 사용자의 모든 게스트 참가 행에서 `share_social`이 `false`가 된다(호스트 행은 트리거가 true로 둔다. 연결이 없으니 보이는 계정은 없다).
- **수동 인증 요청(`social_verification_requests`, JT-502·806, D-12):** `issued`(코드 발급) → `pending`(사용자가 "코드를 적었어요") → `approved`(연결이 `verified_manual`) / `rejected`(사유) 또는 `cancelled`(계정 ID 변경, 같은 플랫폼 새 요청). 코드는 7일 유효하며 만료는 시각으로만 판단한다(크론 없음). 계정마다 열린 요청은 하나다. 운영자는 공개 프로필 소개란에서 코드를 확인하며 캡처를 받거나 저장하지 않는다. 공개 프로필 주소가 없는 LINE·KakaoTalk·WeChat은 대상이 아니다. 처리 목표는 확인 요청 후 24시간.

### 2.4 혜택 (`benefit_redemptions`)

```mermaid
stateDiagram-v2
  [*] --> issued: 체크인 인원 >= min_checked_in (체크인한 전원에게 발급)
  issued --> redeemed: redeem_benefit (직원 확인 후 서버)
  redeemed --> [*]
```

- 같은 `(participant_id, benefit_id)`는 한 번만 발급된다. 늦게 체크인한 사람도 기준이 이미 충족돼 있으면 체크인 순간에 발급받는다.
- `redeemed_at`은 한 번만 기록되며, 이미 사용됐거나 없는 ID면 `ALREADY_REDEEMED_OR_INVALID`.

### 2.5 사용자 계정

```mermaid
stateDiagram-v2
  [*] --> 가입직후: auth.users 생성 → handle_new_user 트리거
  가입직후 --> 온보딩완료: complete_onboarding (19+·약관·개인정보 동의)
  온보딩완료 --> 정지: 운영자가 is_suspended=true
  정지 --> 온보딩완료: 운영자가 해제
  온보딩완료 --> 탈퇴: delete_account (본인, Me)
  가입직후 --> 탈퇴: delete_account (본인, Me)
  탈퇴 --> [*]: Auth soft delete (로그인 불가, 행은 익명으로 남음)
```

- 가입 직후(`is_onboarded=false`)에는 개설·합류가 `PROFILE_INCOMPLETE`로 막힌다.
- `is_suspended=true`도 `PROFILE_INCOMPLETE`로 막힌다(사용자에게 정지 사유를 따로 노출하지 않는다). 장소 요청(`request_venue_slot`)도 같다.
- 온보딩을 마쳤고 정지되지 않았어도 동의한 약관 버전(`users.legal_version`)이 현재(`legal_version()`)와 다르면 개설·합류·장소 요청이 `TERMS_UPDATED`로 막힌다. `accept_legal`로 다시 동의하면 풀린다(02 2.1a). 온보딩이 현재 버전을 기록한다.
- 정지·해제는 운영자가 사유와 함께 `admin_set_user_suspension`으로 한다(JT-803, 02 3.12). 정지하면 아직 시작하지 않은 모임에서 빠진다(늦은 취소 패널티 없음). 호스트였던 모임은 `leave_slot`과 같이 승계(체크인한 게스트 포함)되거나 취소된다. 해제해도 빠진 모임은 되돌리지 않는다.
- 앱은 이미 온보딩한 사용자의 `PROFILE_INCOMPLETE`를 정지로 보고 온보딩 시트 대신 일반 안내를 보인다("정지"라는 말은 쓰지 않는다).

### 2.6 장소 요청 (`venue_requests.status`)

비제휴 장소를 쓰려는 호스트의 요청을 운영자가 점포에 확인하고 승인하는 흐름이다. **승인은 개설 전에** 받는다.

```mermaid
stateDiagram-v2
  [*] --> new: request_venue_slot
  new --> contacting: set_venue_request_contacting (운영자)
  new --> approved: resolve_venue_request(approve)
  contacting --> approved: resolve_venue_request(approve)
  new --> rejected: resolve_venue_request(reject)
  contacting --> rejected: resolve_venue_request(reject)
  new --> cancelled: cancel_venue_request
  contacting --> cancelled: cancel_venue_request
  approved --> cancelled: cancel_venue_request (미사용일 때, 점포 통지 필요)
  new --> expired: desired_start − 3h 경과(크론)
  contacting --> expired: desired_start − 3h 경과(크론)
  approved --> expired: approved_end 경과 + 미사용(크론)
  approved --> approved: create_slot이 사용 (used_slot_id 기록, 1회용)
```

| # | 현재 | 이벤트 | 조건 | 다음 | 부작용 | 담당 |
|---|---|---|---|---|---|---|
| R1 | (없음) | 요청 생성 | 호스트 인증·성인 확인, 24시간 이상 앞, 상한 이내, 처리 중 요청 2건 미만 | `new` | | `request_venue_slot` |
| R2 | `new` | 운영자가 점포 연락 시작 | | `contacting` | `handled_by` 기록 | `set_venue_request_contacting` |
| R3 | `new`/`contacting` | 점포 수락 | 승인 장소가 활성·approved이고 카테고리 허용 유형, 시간대·인원 유효 | `approved` | 장소·시간대·최대 인원 기록, `venue_request_approved` 알림 | `resolve_venue_request` |
| R4 | `new`/`contacting` | 거절 | 사유 코드(`closed` `no_group` `too_far` `type_not_allowed` `no_answer` `other`) | `rejected` | `venue_request_rejected` 알림 | `resolve_venue_request` |
| R5 | `new`/`contacting`/`approved`(미사용) | 사용자 취소 | `used_slot_id` 없음 | `cancelled` | 승인 후 취소면 **운영자가 점포에 통지** | `cancel_venue_request` |
| R6 | `new`/`contacting` | 희망 시작 3시간 전 | | `expired` | `venue_request_expired` 알림 | `slot_maintenance` |
| R7 | `approved`(미사용) | 승인 시간대 종료 | | `expired` | `venue_request_expired` 알림 | `slot_maintenance` |
| R8 | `approved` | `create_slot`이 사용 | 장소·시간대·최대 인원이 승인 범위 이내 | `approved`(사용됨) | `used_slot_id` 기록, `slots.approval_id` 연결 | `create_slot` |

- 운영자는 장소를 직접 등록한다(`venues`에 `source='curated'`, `verification_status='approved'`). 사용자는 장소를 등록할 수 없다.
- 점포가 상시 허용하면 `standing_approval=true`로 두고 `max_party_size`를 기록한다. 이후에는 요청 없이 개설할 수 있다(쓸수록 운영 부담이 줄어든다).

## 3. 시간 규칙

`T` = `start_time`, `E` = `end_time`.

| 시각 | 규칙 | 근거 |
|---|---|---|
| 개설 가능 | `T ≥ now + min_lead_hours` (기본 3시간, 카테고리 `rules`로 조정) | `START_TOO_SOON` |
| 개설 상한 | `T ≤ now + max_lead_hours` (카테고리별, 설정이 없으면 상한 없음) | `START_TOO_FAR` |
| 비제휴 장소 요청 | `desired_start ≥ now + request_lead_hours`(기본 24시간) 그리고 `max_lead_hours` 이내 | `REQUEST_TOO_SOON`, `START_TOO_FAR` |
| 종료 상한 | `E`(Asia/Seoul 시각)가 `rules.latest_end_local` 이하 | `END_TOO_LATE` |
| 합류 가능 | `now < T`이고 슬롯이 `cancelled`/`completed`가 아님 | `SLOT_CLOSED` |
| 무료 취소 마감 | `T − 2h` (`cancel_deadline`, 개설 시 고정) | 이후 취소는 늦은 취소 |
| 자동 취소 판정 | `confirm_deadline`(개설 시 고정: 제휴 `T − 1h`, 비제휴 `T − 3h`) 이후 크론이 `open` 슬롯을 취소 | `slot_maintenance` |
| 요청 만료 | 처리 중 요청은 `desired_start − 3h`, 승인 후 미사용 요청은 `approved_end` 이후 | `slot_maintenance` |
| 체크인 창 | `T − 30분 ≤ now ≤ E`, 슬롯 `confirmed`/`full` | `OUT_OF_WINDOW`, `SLOT_NOT_CONFIRMED` |
| 체크인 코드 | 발급 후 10분 유효, 재발급 시 이전 코드 무효 | `issue_checkin_code` |
| SNS 공개 켜기 | `now < T`까지. 끄기는 언제든 가능 | `set_social_sharing` |
| 노쇼·완료 | `E` 이후 크론(5분 주기). **노쇼 처리 후 완료 처리 순서** | `slot_maintenance` |

- 개설 후 **시간 수정은 지원하지 않는다**(`participants.during`이 슬롯 시간의 사본이라 수정 시 불일치). 취소 후 재개설한다.
- 시간은 `TIMESTAMPTZ`로 저장하고 표시는 `Asia/Seoul` 기준.

### 3.1 카테고리별 개설 가능 시간 (시작값, `activity_categories.rules`)

개설 후 모집 창은 `최소 개설 여유 − 자동 취소 여유`이다(제휴 다이닝: 3h − 1h = 2시간). 4명을 모으려면 모집 창이 충분해야 하므로 최소 여유를 2시간보다 길게 잡았다. **시작값이며 파일럿에서 "개설 여유 시간대별 성사율"을 보고 조정한다**(카테고리 설정만 바꾸면 되고 배포는 필요 없다).

| 카테고리 | 최소 여유 | 최대 여유 | 자동 취소(`confirm_hours_before`) | 비고 |
|---|---|---|---|---|
| `dining_meal`, `dining_drink` (제휴 장소) | 3시간 | 72시간 | 시작 1시간 전 | 당일 저녁 수요 대응 |
| `dining_meal` (비제휴 장소, 운영자 승인) | 6시간 | 72시간 | 시작 3시간 전 | 요청은 시작 24시간 전까지, 점포에 취소를 알릴 시간 확보 |
| `tour_palace`, `tour_museum` | 6시간 | 7일(168h) | 시작 1시간 전 | |
| `tour_trail` | 6시간 | 7일(168h) | 시작 1시간 전 | 종료 상한 17:30(예시), 기상·일몰 검증은 앱 |
| `show_kpop` | 24시간 | 30일(720h) | 시작 1시간 전 | 티켓을 먼저 구한 뒤 모임을 만든다 |

## 4. 비즈니스 규칙

| ID | 규칙 | 구현 |
|---|---|---|
| BR-01 | **정원·성사:** 활성 참가(`joined`+`checked_in`)로 계산. `min` 이상 `confirmed`, `max` 도달 `full`. 인원이 줄면 되돌린다 | `refresh_slot_status` |
| BR-02 | **동시성:** 합류·취소·개설은 슬롯 행을 `FOR UPDATE`로 잠가 직렬화한다. 상태 변경은 RPC 안에서만 | `join_slot`, `leave_slot`, `refresh_slot_status` |
| BR-03 | **Women Only:** `gender='female'`만 합류·개설. 성별은 온보딩 후 사용자가 직접 수정할 수 없다(컬럼 권한) | `join_slot`, `create_slot` |
| BR-04 | **스왑:** 시간이 겹치면 `TIME_CONFLICT`(`conflict_slot_id` 포함). `swap=true`로 재호출하면 기존 일정 취소와 신규 합류가 한 블록에서 처리된다(합류 실패 시 취소도 롤백). 겹치는 일정이 2개 이상이면 `MULTIPLE_CONFLICTS`, 호스트 일정은 `HOST_CANNOT_SWAP`, 체크인한 일정은 `ALREADY_CHECKED_IN_ELSEWHERE` | `join_slot` |
| BR-05 | **호스트 이탈:** 다른 `joined` 게스트가 있으면 가장 먼저 합류한 게스트가 호스트가 되고(`slots.host_id` 갱신, `host_promoted` 알림), 없으면 슬롯 취소 | `leave_slot` |
| BR-06 | **취소·노쇼:** `cancel_deadline` 이후 취소는 늦은 취소로 기록하고 매너 점수를 차감한다(−0.5, `late_cancel_penalty()`). 교체로 빠지는 것도 같다(D-9 G7). 시작 후에도 체크인 전이면 나갈 수 있고 늦은 취소다(G8). 종료 후까지 체크인하지 않으면 `no_show`(−1.0, `no_show_penalty()`). 단 `host_code` 모임에서 호스트가 끝까지 체크인하지 않았으면 게스트는 노쇼가 아니라 패널티 없는 취소이고 호스트만 노쇼다(G12). 수치는 D-20으로 확정(파일럿 데이터를 보고 조정) | `leave_slot`, `join_slot`, `slot_maintenance` |
| BR-07 | **체크인:** 확정된 슬롯의 `joined` 참가자만, 체크인 창 안에서, 1회. `verified_visits`는 서버 함수에서만 증가하며 `host_code` 슬롯은 체크인 인원이 `min` 이상일 때만 인정한다(BR-22). `host_code` 슬롯의 호스트는 체크인 코드를 받는 순간 체크인한다(JT-404b) | `perform_check_in`, `issue_checkin_code` |
| BR-08 | **혜택:** 체크인 인원이 `min_checked_in` 이상이면 체크인한 전원에게 1인 1회 발급. 사용은 서버가 기록 | `perform_check_in`, `redeem_benefit` |
| BR-09 | **자동 처리(5분 주기):** ① `confirm_deadline`까지 `open`이면 슬롯 취소 + 참가자 취소 + 알림 ② 종료 후 `joined`는 `no_show`(호스트가 체크인하지 않은 `host_code` 모임의 게스트는 패널티 없는 취소, G12) ③ `confirmed`/`full` 슬롯은 `completed` ④ 장소 요청 만료 + 알림 ⑤ 리마인더: `confirmed`/`full` 모임의 `joined` 참가자(호스트 포함)에게 시작 2시간 전(`reminder_lead()`)부터 시작 전까지 한 번(`reminder`, 인앱 + 이메일, I-7). 보낸 리마인더는 취소·나가기 뒤에도 남는다 | `slot_maintenance` |
| BR-10 | **차단:** 차단 관계(방향 무관)의 사용자가 활성 참가 중인 슬롯에는 합류할 수 없다. 사유는 노출하지 않는다(`NOT_AVAILABLE`) | `join_slot` |
| BR-11 | **성인 확인:** 카테고리 `min_age`가 19 이상이면 `adult_confirmed_at`이 없는 사용자는 개설·합류 불가 (현재 전 카테고리 19) | `join_slot`, `create_slot` |
| BR-12 | **장소 수용량:** 같은 장소에서 시간이 겹치는 활성 슬롯 수는 `venues.max_concurrent_slots` 미만이어야 개설 가능. **비제휴 장소는 동시에 1개만** | `create_slot` |
| BR-13 | **시간대:** 저장 UTC(`TIMESTAMPTZ`), 표시·종료 상한 판정은 `Asia/Seoul` | 앱 + DB |
| BR-14 | **탈퇴:** 삭제가 아니라 익명화. 본인이 Me에서 바로 한다(정지 중이면 불가). 시작 전 모임에서 빠지고(늦은 취소 아님) 호스트 모임은 승계·취소. 개인정보 칸과 SNS·인증·알림·차단 행을 지우고 지난 기록은 이름 없이 남긴다. 로그인 수단은 Auth soft delete로 없애고 같은 이메일은 새 계정이 된다(D-19, 02 3.18) | `delete_account` + 앱 서버 |
| BR-15 | **호스트 자격(D-21, JT-310·312):** `host_trust_required` 카테고리는 SNS 연결(미인증 포함), 본인 인증, 점포 호스트(`store_hosts`) 중 하나가 있어야 개설·장소 요청 가능(`can_host`). 점포 계정도 자격이 있으므로 다른 장소에서 개인 호스트처럼 열 수 있다(D-21h). 인증 여부는 배지로만 구분한다("계정 인증"/"본인 인증"/"계정 미확인"). 여성 전용도 같은 기준이다(D-21e). 게스트에게는 요구하지 않는다 | `create_slot`, `is_trust_verified` |
| BR-16 | **SNS 공개(D-21, JT-311):** 호스트의 SNS는 호스트가 되는 조건이라 토글 없이 로그인 사용자에게 합류 전에도 공개한다(호스트 참가 행 `share_social`은 트리거가 항상 true). 게스트는 기본 비공개, 모임별 동의, 게스트끼리는 상호 공개(둘 다 공개를 켠 경우. 호스트는 항상 공개이므로 공개를 켠 게스트를 본다). 열람은 `get_slot_social_links`만 사용. 점포 호스트의 점포 이름·주소도 같은 규칙으로 로그인 사용자에게 공개(`get_slot_host_store`, JT-312). Women Only 슬롯은 비참가 비여성에게 비공개, 차단 관계는 제외 | `get_slot_social_links`, `get_slot_host_store` |
| BR-17 | **SNS 변경·삭제:** 계정 ID가 바뀌면 인증 초기화, 연결이 모두 사라지면 모든 모임 공개 해제 | `upsert_social_link`, `remove_social_link` |
| BR-18 | **카테고리 개설 규칙:** `requires_partner_venue`, `allow_non_partner_venue`, `allowed_venue_types`, `rules`(`min_lead_hours`, `max_lead_hours`, `confirm_hours_before`, `latest_end_local`), `non_partner_rules`를 카테고리 테이블에서 읽어 검증. 카테고리 이름으로 분기하지 않는다 | `create_slot` |
| BR-19 | **비제휴 장소(운영자 승인):** 제휴가 필요한 카테고리에서 비제휴 장소는 `allow_non_partner_venue`가 켜진 카테고리(현재 `dining_meal`)의 승인된(`approved`) `curated` 장소에서만, ① 호스트의 승인된 요청(1회용, 승인된 시간대·최대 인원 이내) 또는 ② 점포의 상시 허용(`standing_approval`, `max_party_size` 이내)이 있을 때 개설할 수 있다. 없으면 `VENUE_APPROVAL_REQUIRED`, 범위를 벗어나면 `APPROVAL_OUT_OF_RANGE`. 비제휴 주점(`dining_drink`)과 사용자가 직접 추가한 장소(`user_added`)는 허용하지 않는다 **D-21로 추가 예정(JT-313):** 개인 호스트는 이 승인 흐름과 별개로 장소 이름·주소를 직접 입력해 열 수 있다(`host_code`, 혜택 없음, 식사·주점 모두, 시간 규칙은 제휴 값과 같게. D-21c·d) | `create_slot`, `request_venue_slot`, `resolve_venue_request` |
| BR-20 | **개설 가능 시간:** 최소 여유(기본 3시간)와 최대 여유(카테고리별)를 `activity_categories.rules`에서 읽는다. 비제휴 장소는 요청을 시작 24시간 전까지 해야 하고 개설은 6시간 전까지, 인원 미달 자동 취소는 3시간 전이다 | `create_slot`, `request_venue_slot` |
| BR-21 | **체크인 방식은 슬롯에 확정:** 제휴 장소이고 카테고리가 `venue_qr`이면 QR, 그 외에는 `host_code`. 방식이 맞지 않는 호출은 `CHECKIN_METHOD_MISMATCH`. QR 경로는 서버가 `slots.checkin_method='venue_qr'`와 장소 일치를 직접 확인한다 | `create_slot`, `issue_checkin_code`, `check_in_with_code` |
| BR-22 | **방문 인증:** `venue_qr` 슬롯은 체크인 즉시 +1. `host_code` 슬롯은 체크인 인원이 `min`에 도달하는 순간 먼저 체크인한 참가자 전원에게 소급 +1, 이후에는 본인만 +1(지인 계정끼리의 부풀리기 방지) | `perform_check_in` |
| BR-23 | **장소 요청 제한:** 처리 중이거나 미사용 승인 상태인 요청은 사용자당 최대 2건. 호스트 인증·성인 확인 조건은 개설과 동일. 요청 취소는 미사용 상태에서만 가능하며, 이미 승인된 요청의 취소는 운영자가 점포에 알려야 한다 | `request_venue_slot`, `cancel_venue_request` |
| BR-24 | **리뷰(상호 평가):** 모임에 체크인한 참가자가 체크인한 다른 참가자(호스트 포함)를 종료 후 7일 안에, 대상마다 1회 평가한다(별점 1~5 필수, 태그 선택: 긍정 5 + 부정 3). 노쇼·취소한 사람은 쓰지도 받지도 않고, 취소된 모임은 평가하지 않는다. 별점은 즉시 받은 사람의 매너 점수에 반영한다(5 +0.2, 4 +0.1, 3 0, 2 −0.2, 1 −0.5, 0.0~99.9. G11, D-20 확정). 개별 리뷰는 작성자만 읽는다 | `submit_review`, `list_my_review_targets` |
| BR-25 | **점포 호스트(D-21a·b·f·h, JT-312):** 일반 계정이 Me에서 점포 이름·유형(음식점·주점·호텔·게스트하우스)·지역·주소·점포 주소(허용 도메인: 구글 지도, 네이버 지도, 카카오맵, https 홈페이지. 단축 URL 거절)를 입력하면 점포 호스트가 되고 그 계정 전용 장소(`source='store'`)가 생긴다. 그 장소에서는 점포 계정만 열고, 승인 흐름 없이 제휴 시간 규칙(`rules`)을 쓰며, `host_code` 체크인, 혜택 없음, 동시 1개다. 해제는 점포에 열린 예정 모임이 없을 때만(`STORE_HAS_TABLES`). **제휴 장소 연결(D-21i·j·k, JT-312b):** 운영자가 점포 계정을 제휴 장소 하나에 연결한다(1대 1). 연결하면 자기 장소는 닫히고(예정 모임이 있으면 `STORE_HAS_TABLES`) 점포는 연결된 제휴 장소에서 연다(QR 체크인, 혜택, 제휴 장소는 다른 호스트도 계속 쓴다). 그 계정이 호스트인 모든 모임에 "제휴 점포" 배지가 보이고 "계정 미확인"은 사라진다. 해제하면 자기 장소가 다시 열리고 이미 연 제휴 장소 모임은 그대로다. 호스트가 빠져 게스트가 승계하면 그 모임은 그대로 점포에서 진행된다 | `save_store_host`, `remove_store_host`, `create_slot`, `get_slot_host_store`, `admin_link_store`, `admin_unlink_store` |
| BR-26 | **장소 직접 입력(D-21c·d, JT-313):** 개인 호스트는 카테고리의 `allow_free_venue`가 켜진 곳(현재 `dining_meal`, `dining_drink`)에서 목록에 없는 장소의 이름(1~80자)·지역·주소(1~200자)를 입력해 연다. 모임마다 장소 행(`source='user_added'`, 주인=호스트)을 새로 만들고 다시 쓰지 않는다. 승인 없음, 시간 규칙은 제휴 값(`rules`), 체크인은 `host_code`, 혜택 없음, 동시 1개. 장소 이름·지역은 누구에게나, 주소는 로그인 사용자에게만 보이며(Women Only·차단은 BR-16) 구글 지도 검색 링크로 연다. 카드·상세에 "제휴 장소 아님"을 표시한다 | `create_free_venue_slot`, `get_slot_place_address`, `create_slot` |

## 5. 카테고리 파라미터가 쓰이는 곳

| 컬럼 | 사용처 | 효과 |
|---|---|---|
| `enabled` | `create_slot`, 피드 탭 노출, RLS(읽기) | `false`면 개설 불가(`CATEGORY_DISABLED`), UI에서 숨김 |
| `allowed_venue_types` | `create_slot` | 장소 유형 불일치면 `VENUE_INVALID` |
| `requires_partner_venue` | `create_slot` | 제휴 장소가 아니면 비제휴 흐름(`allow_non_partner_venue`와 승인)이 필요 |
| `allow_non_partner_venue` | `create_slot`, `request_venue_slot` | `false`면 비제휴 장소 불가(`VENUE_NOT_PARTNER`), 요청도 불가(`NON_PARTNER_NOT_ALLOWED`) |
| `non_partner_rules` | `create_slot`, `request_venue_slot` | `request_lead_hours`(기본 24), `min_lead_hours`, `confirm_hours_before`(기본 3) |
| `default_min/max`, `default_duration_min` | `create_slot`(인자가 NULL일 때), 개설 폼 기본값 | |
| `min_age` | `create_slot`, `join_slot` | 19 이상이면 성인 확인 필요 |
| `host_trust_required` | `create_slot`, `request_venue_slot` | 호스트 자격(`can_host`: SNS 연결 또는 본인 인증) 필요 여부 |
| `rules` | `create_slot`, `request_venue_slot` | `min_lead_hours`(기본 3), `max_lead_hours`, `confirm_hours_before`(기본 1), `latest_end_local` |
| `checkin_method` | `create_slot`(슬롯 방식의 기본값) | 실제 방식은 개설 시 `slots.checkin_method`에 확정되며, 앱은 **슬롯 값**으로 분기한다 |
| `requires_ticket` | `create_slot` | `slots.ticket_policy`를 `each_buys_own`으로 설정 |
| `is_alcohol` | (현재 RPC에서 사용하지 않음) | 정보용. 성인 확인은 `min_age`로 판단 |

## 6. 불변식 (테스트의 기준)

1. 한 사용자의 활성 참가 행들의 `during`은 서로 겹치지 않는다. (DB `EXCLUDE` 제약)
2. `slots.joined_count` = 활성 참가 수. (`refresh_slot_status` 호출 후)
3. `cancelled`/`completed`가 아닌 슬롯의 `status`는 활성 참가 수로 계산한 값과 일치한다.
4. 활성 슬롯에는 `role='host'`인 활성 참가자가 정확히 1명 있고 `slots.host_id`와 같다.
5. `cancelled`, `completed` 슬롯에는 `joined` 상태 참가자가 남지 않는다(`completed`에서는 `no_show` 처리 후 전환).
6. `verified_visits`는 체크인 성공 시에만 증가한다. 클라이언트는 쓸 수 없다.
7. `(participant_id, benefit_id)` 혜택은 한 번만 발급되고 `redeemed_at`은 한 번만 기록된다.
8. 계정 ID가 바뀐 `social_links`는 `unverified`이다.
9. `slots.checked_in_count` = 그 모임의 `checked_in` 참가 수. 참가 상태가 바뀔 때 트리거(`participants_checked_in_count`)가 다시 센다. 클라이언트는 쓸 수 없다(JT-406, 표시용).
9. `gender`는 사용자가 온보딩 후 직접 바꿀 수 없다.
10. 클라이언트는 `venue_secrets`, `slot_checkin_codes`를 읽을 수 없다.
11. 승인된 요청은 한 번만 쓸 수 있다. `venue_requests.used_slot_id`가 채워진 요청으로는 다시 개설할 수 없다.
12. 제휴가 필요한 카테고리의 비제휴 장소 슬롯에는 승인 요청(`approval_id`) 또는 점포의 상시 허용이 있어야 한다.
13. `host_code` 슬롯에서 체크인 인원이 `min` 미만이면 아무도 `verified_visits`가 증가하지 않는다.
14. `slots.checkin_method`와 `confirm_deadline`은 개설 시 정해지고 이후 바뀌지 않는다.

## 7. 알려진 한계와 결정 필요 사항

| ID | 상태 | 내용 | 조치 |
|---|---|---|---|
| G1 | **수정됨** | 겹치는 일정이 2개 이상일 때 교체가 기존 일정만 취소하고 합류는 실패한 채 커밋될 수 있었음 | 취소와 합류를 한 블록에서 처리하고, 2개 이상이면 `MULTIPLE_CONFLICTS` 반환 |
| G2 | **수정됨** | 자동 취소된 슬롯의 참가자가 `joined`로 남아 그 시간대에 개설·합류가 막힘 | `slot_maintenance`가 참가자도 `cancelled`로 정리 |
| G3 | **구현됨** | DB에 관리자 역할이 없었다 | JT-801(D-3): `operators` 표(단일 역할), TOTP 2단계 인증 필수, 감사 로그 `admin_audit_log`(02 3.10) |
| G4 | **구현됨** | 리뷰 작성 RPC가 없어 `reviews`와 매너 점수 반영 경로가 없었다 | JT-604: `submit_review`, `list_my_review_targets`(BR-24) |
| G5 | 해결 | 탈퇴 익명화(`delete_account`, 02 3.18). 운영자 사용자 화면은 "Deleted" 상태와 탈퇴일을 보이고 정지 폼을 숨기며, 신고·모임 관리 화면은 이름 옆에 "Deleted" 꼬리표를 붙이고, DB도 탈퇴한 계정의 정지를 `ACCOUNT_DELETED`로 막는다(02 3.12) | D-19 |
| G6 | 검토 | `create_slot`/`join_slot`은 `share_social=true`인데 SNS 연결이 없어도 막지 않는다(열람 결과가 비어 있을 뿐). `set_social_sharing`만 `NO_SOCIAL_LINK` 반환 | UI는 토글을 비활성으로 두고, 서버 보강 여부 결정 |
| G7 | **결정됨(D-9)** | 교체로 나가는 취소는 늦은 취소로 기록하지 않아 마감 이후 교체로 패널티를 피할 수 있었다 | 겹치는 일정의 `cancel_deadline`이 지났으면 교체도 늦은 취소(`late_cancel`, 매너 점수 차감). `TIME_CONFLICT`의 `conflict_late_cancel`과 교체 대화상자가 미리 알린다(JT-212) |
| G8 | **결정됨(D-9)** | 시작 이후에도 체크인 전까지 `leave_slot` 가능(늦은 취소로 처리) | 현재 동작 유지: 막지 않고 늦은 취소로 처리한다 |
| G9 | 검토 | `issue_checkin_code`는 슬롯 확정 여부를 보지 않음(체크인 단계에서 `SLOT_NOT_CONFIRMED`로 막힘) | UI에서 확정된 슬롯에만 버튼 노출 |
| G10 | 앱 필요 | `check_in_with_code` 시도 횟수 제한이 DB에 없음 | 서버 계층 rate limit 필수 |
| G11 | **결정됨(D-20)** | 매너 점수 차감값(−0.5, −1.0)과 리뷰 가감값(+0.2 ~ −0.5, BR-24) | 예시값을 파일럿 값으로 확정. 값은 함수 한 곳씩: `late_cancel_penalty` `no_show_penalty` `review_manner_delta`(기한은 `review_window`). 매너 점수는 아직 화면에 보이지 않고 아무것도 막지 않는 기록용이라, 파일럿 데이터를 보고 조정한다(마이그레이션 `20270110000000`) |
| G12 | **결정됨(D-9)** | `host_code` 슬롯에서 호스트가 오지 않으면 참가자 체크인이 불가능 | 종료 후 크론이 그 모임의 `joined` 게스트를 패널티 없는 취소로 남기고(`late_cancel`=false), 호스트만 `no_show`(JT-212) |
| G13 | 검토 | 정원이 찬 모임에 자리가 생겨도 알림이 없다(`slot_unconfirmed`만 있음) | 대기 알림 기능 후속 검토 |
| G14 | **구현됨** | 승인 후 사용자가 요청을 취소하면 점포에 알리는 일은 운영자가 수동으로 한다(취소된 `approved` 요청: `status='cancelled' AND resolved_at IS NOT NULL`) | JT-805: `/admin/requests?status=notify` 목록과 운영자 첫 화면 건수. 점포 통지는 전화(09 13절) |
| G15 | **구현됨** | `resolve_venue_request`의 `p_operator`는 앱 서버가 운영자 권한을 검증한 뒤 넘기는 값이었고 DB가 검증하지 않았다 | 앱 가드는 JT-801(`runOperatorAction`이 세션의 운영자 id를 넘기고 감사 로그를 남긴다). 운영자 RPC는 모두 DB에서도 `operators`를 확인한다(`log_admin_action`, `admin_set_report_status`, `admin_set_user_suspension`, `admin_cancel_slot`, `admin_save_venue`, `admin_rotate_venue_qr`, `admin_set_staff_pin`, `admin_save_benefit`, `admin_save_hotel`, `admin_rotate_hotel_code`, JT-805의 `resolve_venue_request`·`set_venue_request_contacting`·`admin_save_curated_venue`) |
| G16 | **결정 변경(D-21)** | 사용자가 직접 추가하는 장소(`user_added`)와 비제휴 주점(`dining_drink`의 `allow_non_partner_venue=false`)은 허용하지 않았다 | 개인 호스트의 장소 직접 입력은 식사·주점 모두 허용한다(D-21d). JT-313에서 구현했다(BR-26). 비제휴 주점의 운영자 승인 흐름은 여전히 만들지 않는다 |
| G17 | 결정됨(D-13) | 새 요청이 들어왔을 때 운영자에게 알리는 채널이 없다(`notifications`는 사용자 대상) | D-13: 운영자 알림 없이 대기열(`/admin/requests`)과 운영자 첫 화면 건수로 처리한다. 처리 목표는 접수 후 12시간(넘기면 강조). 운영자 알림(이메일 등)은 파일럿 뒤 필요하면 후속 |
| G18 | **구현됨** | 승인 후 점포가 마음을 바꾸거나 영업을 못 하게 되면 해당 슬롯을 운영자가 강제 취소해야 한다(참가자 정리 포함, S9) | JT-804: `/admin/tables/[id]`에서 `admin_cancel_slot`(사유 `venue_unavailable` 등). 점포 통지는 운영 절차 |
| G19 | 앱 필요 | 장소가 `flagged`/`blocked`로 바뀌면 클라이언트는 그 장소를 조회할 수 없다. 이미 개설된 슬롯은 유지되므로 화면은 장소 정보를 못 읽는 경우를 처리해야 한다 | 슬롯 카드의 장소 대체 표시 |
| G20 | 검토 | 승인 시간대는 운영자가 입력한 값이므로, 점포 확인의 정확성은 운영 절차(SOP)에 달려 있다 | 운영 SOP·확인 기록 보관 정책 |
| G21 | **결정됨(D-9)** | `leave_slot`의 승계 대상은 `joined` 게스트뿐이라, 게스트가 먼저 체크인한 뒤 호스트가 떠나면 모임이 취소되고 그 게스트는 `checked_in`으로 남았다(JT-902에서 확인) | 승계 대상에 체크인한 게스트도 넣는다(`joined`·`checked_in` 중 가장 먼저 합류한 사람). 나가기·정지·탈퇴가 같은 `promote_next_host()`를 쓴다(JT-212) |
| G22 | **결정됨(D-21), 남는 위험** | 주소만 입력한 호스트·점포는 본인 계정이라는 보장이 없다(남의 SNS·점포 주소로 사칭 가능). 장소 직접 입력 모임은 사적인 장소일 수 있다 | 배지("확인됨"/"계정 미확인"/"제휴 점포")로 게스트가 판단하고, 신고·운영자 정지로 대응한다. 여성 전용 모임도 미확인 호스트가 열 수 있어(D-21e) 성별 사칭 위험이 남는다. 제휴 아닌 주점 모임도 허용한다(D-21d). 법무 확인(D-11 호스트 역할, 주류 표현)에 포함 |
