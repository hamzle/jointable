# 03. 권한 (Permissions)

> 누가 무엇을 읽고 쓸 수 있는지의 기준 문서다. 상태 전이와 규칙은 `01-domain-rules.md`, RPC 입출력은 `02-rpc-contract.md`.
> 이 문서는 마이그레이션에 적용된 실제 권한(RLS 정책, 테이블·컬럼 GRANT, 함수 EXECUTE)을 정리한 것이다(JT-007, 2027-01-02 기준 `20270111000000`까지).
> 권한을 바꾸면 이 문서와 `supabase/tests/database/permissions_catalog.test.sql`의 기대값을 **함께** 고친다. 둘이 다르면 pgTAP이 실패한다(6절).

## 1. 원칙

1. **기본 거부.** `public`의 모든 테이블은 RLS가 켜져 있다. 정책이 없는 테이블은 GRANT가 있어도 클라이언트에게 0행이다.
2. **쓰기는 RPC로만.** 클라이언트(anon·authenticated)가 직접 INSERT/UPDATE/DELETE할 수 있는 곳은 2.3절의 네 군데뿐이고, 모두 본인 행·허용 컬럼으로 묶여 있다. `slots`·`participants`에는 쓰기 정책이 없다.
3. **타인 정보는 `slot_roster` 뷰와 `get_slot_social_links`·`list_my_blocks`로만** 읽는다. `users`·`social_links`는 본인 행만 보인다.
4. **비밀값은 service role만.** `venue_secrets`(QR 서명 키, 직원 PIN 해시)와 `slot_checkin_codes`(6자리 코드)는 정책이 없어 클라이언트에게 항상 0행이다.
5. **UI 제어는 보조.** 버튼을 숨겨도 최종 판단은 RPC와 RLS가 한다.

## 2. 역할

| 역할 | 누구 | 어떻게 접근하나 |
|---|---|---|
| `anon` | 로그인하지 않은 방문자 | 브라우저·서버 컴포넌트의 Supabase 클라이언트(anon 키). 공개 카탈로그와 열린 모임만 읽는다 |
| `authenticated` | 로그인한 사용자 | 같은 클라이언트, 세션 JWT. `auth.uid()`로 본인 행을 가린다 |
| `service_role` | 앱 서버 | `src/lib/supabase/admin.ts`에서만 만든다(`server-only`). RLS를 건너뛴다. 서버 전용 RPC(4.3절)를 부른다 |
| 운영자 | `operators`에 회수되지 않은 행이 있는 `authenticated` 사용자 | DB 역할이 아니다. 앱 서버가 운영자·2단계 인증을 확인한 뒤 service role로 운영자 RPC를 부른다(5절) |
| `postgres` | 마이그레이션, pg_cron | `slot_maintenance`·`request_email_dispatch` 같은 크론 잡이 이 권한으로 돈다 |

## 3. 테이블·뷰 권한 매트릭스

### 3.1 읽기

표의 "anon / authenticated"는 RLS 정책을 적용한 뒤 보이는 행이다. GRANT는 대부분 `SELECT`가 있지만, 정책이 행을 가린다. 이 GRANT는 Supabase 기본값에서 온 것이었으나 `20270108000000_explicit_api_grants.sql`부터 마이그레이션에 명시돼 있다(6.1).

| 테이블 | RLS | anon | authenticated | 비고 |
|---|---|---|---|---|
| `activity_categories` | 켜짐 | `enabled`인 행 | `enabled`인 행 | 정책 `read_all` |
| `areas` | 켜짐 | `enabled`인 행 | `enabled`인 행 | 정책 `read_all` |
| `hotels` | 켜짐 | `active`인 행 | `active`인 행 | 정책 `read_all` |
| `venues` | 켜짐 | `active`이고 `verification_status='approved'` | 같음 + 본인 점포 장소(닫힌 것 포함) | 정책 `read_all`. `flagged`/`blocked` 장소는 개설된 모임이 있어도 안 보인다(01 G19). 정책 `read_own_store`(authenticated, `owner_user_id = auth.uid()`, JT-312b): 제휴 장소에 연결돼 닫힌 자기 점포를 Me에서 보기 위해. 개설 목록은 앱이 `active`만 고른다 |
| `venue_benefits` | 켜짐 | `active`인 행 | 같음 | 정책 `read_all` |
| `venue_walk_times` | 켜짐 | 전부 | 전부 | 정책 `read_all` |
| `slots` | 켜짐 | `open`·`confirmed`·`full` | 위 + 본인이 호스트이거나 참가한(상태 무관) 모임 | 정책 `slots_read`. 취소·완료 모임은 호스트·참가자만 |
| `slot_roster` (뷰) | 뷰 | `open`·`confirmed`·`full` 모임의 활성 참가 행 | 위 + 본인이 호스트이거나 참가한 모임의 활성 참가 행 | 소유자 권한으로 `participants`·`users`를 읽는 뷰라 `slots_read`와 같은 조건을 뷰 안에 쓴다(`slots_read`를 바꾸면 함께 고친다). 정해진 컬럼만(3.4), SELECT만 GRANT |
| `participants` | 켜짐 | 0행 | 본인 행 | 정책 `participants_select_own`. 타인 참가는 `slot_roster`로 |
| `users` | 켜짐 | 0행 | 본인 행 | 정책 `users_select_own` |
| `social_links` | 켜짐 | 0행 | 본인 행 | 정책 `social_select_own`. 타인 계정은 `get_slot_social_links`로만 |
| `social_verification_requests` | 켜짐 | 거부 | 본인 행 | anon에는 GRANT 없음 |
| `store_hosts` | 켜짐 | 거부 | 본인 행(`store_hosts_select_own`) | 점포 호스트(JT-312). anon에는 GRANT 없음. 쓰기는 `save_store_host`·`remove_store_host`, 타인 열람은 `get_slot_host_store`만 |
| `identity_verifications` | 켜짐 | 0행 | 본인 행 | 결과만 저장(신분증 원본 없음) |
| `identity_verification_sessions` | 켜짐 | 거부 | 본인 행 | anon에는 GRANT 없음 |
| `notifications` | 켜짐 | 0행 | 본인 행 | 정책 `notif_select_own`. Realtime 게시 대상 |
| `blocks` | 켜짐 | 0행 | 본인이 차단한 행 | 정책 `blocks_own`(차단당한 쪽은 볼 수 없다) |
| `reports` | 켜짐 | 거부 | 본인이 낸 신고(허용 컬럼만, 3.2) | 정책 `reports_select_own` |
| `reviews` | 켜짐 | 0행 | 본인이 쓴 리뷰 | 정책 `reviews_select_reviewer`. 받은 리뷰는 매너 점수로만 드러난다 |
| `benefit_redemptions` | 켜짐 | 0행 | 본인 참가에 발급된 혜택 | 정책 `redemptions_select_own` |
| `venue_requests` | 켜짐 | 0행 | 본인 요청 | 정책 `venue_requests_select_own` |
| `venue_secrets` | 켜짐 | 0행 | 0행 | **정책 없음**(불변식 10). service role만 |
| `slot_checkin_codes` | 켜짐 | 0행 | 0행 | **정책 없음**(불변식 10). service role만 |
| `user_added_places` | 켜짐 | 거부 | 거부 | 직접 입력 장소의 주소(JT-313). GRANT·정책 없음. 쓰기는 `create_free_venue_slot`, 읽기는 `get_slot_place_address`(로그인 사용자, BR-16 적용)만 |
| `operators` | 켜짐 | 거부 | 거부 | GRANT 없음. 본인이 운영자인지는 `am_i_operator()` |
| `admin_audit_log` | 켜짐 | 거부 | 거부 | service role은 SELECT만(쓰기는 `log_admin_action`) |
| `user_suspensions` | 켜짐 | 거부 | 거부 | service role은 SELECT만(쓰기는 정지 RPC) |
| `slot_cancellations` | 켜짐 | 거부 | 거부 | service role은 SELECT만(쓰기는 `admin_cancel_slot`) |
| `rate_limits` | 켜짐 | 거부 | 거부 | `hit_rate_limit`만 쓴다 |
| `cron_monitors` | 켜짐 | 거부 | 거부 | 크론 감시 설정(02 3.9) |

"0행"은 GRANT는 있고 정책이 행을 가리는 경우, "거부"는 GRANT가 없어 `42501` 권한 오류가 나는 경우다. 둘 다 클라이언트는 읽지 못한다.

### 3.2 컬럼 단위 GRANT

테이블 전체가 아니라 일부 컬럼만 허용한 곳이다. 나머지 컬럼은 `42501`.

| 테이블 | 역할 | 권한 | 컬럼 |
|---|---|---|---|
| `users` | authenticated | UPDATE | `display_name` `avatar_url` `languages` `current_hotel_id` `locale` `email_notifications` |
| `notifications` | authenticated | UPDATE | `read_at` |
| `reports` | authenticated | INSERT | `reporter_id` `target_user_id` `slot_id` `reason` `detail` |
| `reports` | authenticated | SELECT | `id` `reporter_id` `target_user_id` `slot_id` `reason` `detail` `status` `created_at`(운영자 메모·처리자는 안 보인다) |

### 3.3 클라이언트가 직접 쓸 수 있는 곳

| 테이블 | 동작 | 조건 | 용도 |
|---|---|---|---|
| `users` | UPDATE | 본인 행(`users_update_own`) + 3.2의 컬럼만 | 표시 이름, 언어, 숙소, 알림 설정. **성별·국적·연령대·성인 확인·약관·점수·정지·탈퇴 컬럼은 바꿀 수 없다**(불변식 9) |
| `notifications` | UPDATE | 본인 행(`notif_update_own`) + `read_at`만 | 읽음 표시 |
| `reports` | INSERT | `reporter_id = auth.uid()`(`reports_insert_own`) + 3.2의 컬럼만 | 신고(S8) |
| `blocks` | INSERT·DELETE·SELECT | `blocker_id = auth.uid()`(`blocks_own`) | 차단·해제. UPDATE GRANT는 없다 |

이 밖의 모든 쓰기는 RPC(4절)를 거친다.

### 3.4 필드 가시성

| 정보 | 본인 | 같은 모임·다른 사용자 | 비로그인 | 운영자 화면 |
|---|---|---|---|---|
| 이메일 | `users` | 안 보임 | 안 보임 | service role로 조회(개인정보, 로그에 남기지 않는다) |
| 표시 이름 | 전체 | 첫 단어만(`slot_roster.first_name`) | 첫 단어만 | 전체 |
| 국적·연령대·성별 | `users` | `slot_roster` | `slot_roster`(D-2) | 전체 |
| 방문 횟수(`verified_visits`) | `users` | `slot_roster` | `slot_roster` | 전체 |
| 매너 점수 | `users` | 안 보임 | 안 보임 | 전체 |
| 인증 여부 | `social_links`·`identity_verifications`·`store_hosts` | 배지만(`sns_verified`, `id_verified`, `store_partner`) | 배지만 | 전체 |
| SNS 계정 | `social_links` | `get_slot_social_links`의 공개 규칙(01 BR-16)대로만 | 안 보임(호스트 계정은 로그인 후 보임) | 전체 |
| 직접 입력 장소 주소(JT-313) | 전체 | 로그인 사용자(`get_slot_place_address`, Women Only·차단은 BR-16 유지) | 안 보임(이름·지역만) | 전체 |
| 호스트 링크(D-21) | 전체 | 호스트의 SNS(`get_slot_social_links`, JT-311)와 점포 이름·주소(`get_slot_host_store`, JT-312)는 로그인 사용자에게 토글 없이 공개(Women Only·차단은 BR-16 유지) | 안 보임 | 전체 |
| 참가 상태·역할 | `participants` | `slot_roster.role`·`status`(활성 참가만) | 같음 | 전체 |
| 정지·탈퇴 여부 | `users` | 안 보임 | 안 보임 | 전체 |

D-21 권한: 호스트 자격 판정 `can_host`(service role만, JT-310, 4.3), 점포 전환·해제·열람 RPC(4.2, JT-312a)는 반영했다. 점포 장소(`venues.source='store'`)는 다른 장소처럼 누구나 읽지만, 개설 목록에는 본인 점포만 나온다(앱 조회 조건. 남의 점포에서 여는 것은 `create_slot`이 `VENUE_INVALID`로 막는다). 점포 계정과 제휴 장소 연결(`admin_link_store`·`admin_unlink_store`, 운영자, service role만, JT-312b, 4.3)과 주인의 닫힌 점포 장소 읽기(`read_own_store`)도 반영했다. 장소 직접 입력 개설(JT-313)도 반영했다: 모임마다 장소 행(`venues.source='user_added'`, 주인=호스트)을 만들고, 이름·지역은 다른 장소처럼 누구나 읽지만 주소는 `venues.address`에 두지 않고(CHECK `venues_user_added_address_chk`) `user_added_places`에만 둔다. 주소는 로그인 사용자만 `get_slot_place_address`로 읽는다. 직접 입력 장소는 개설 목록에 나오지 않고(앱 조회 조건) 다른 사람이나 같은 호스트가 다시 쓰면 `create_slot`이 `VENUE_INVALID`로 막는다. 추가하는 함수·정책은 4절과 `permissions_catalog.test.sql`에 함께 올린다.

`slot_roster` 컬럼은 정확히 `slot_id` `role` `status` `user_id` `first_name` `nationality` `age_group` `gender` `verified_visits` `shares_social` `sns_verified` `id_verified` `store_partner`이고, 행은 `joined`·`checked_in` 참가 중 그 모임을 볼 수 있는 것뿐이다(3.1). 컬럼을 늘리면 이 문서와 카탈로그 테스트를 함께 고친다.

### 3.5 Realtime

게시(`supabase_realtime`) 대상은 `slots`(좌석 수·상태 갱신)와 `notifications`(알림 센터)뿐이다. Realtime도 RLS를 따르므로 구독자는 3.1에서 읽을 수 있는 행의 변경만 받는다. `participants`는 게시하지 않는다(CLAUDE.md 10절).

## 4. 함수 실행 권한

모든 RPC는 `SECURITY DEFINER`이고 함수 안에서 `auth.uid()`·소유 관계를 다시 확인한다. 아래 표는 DB의 EXECUTE 권한이다.

### 4.1 사용자 RPC (anon·authenticated 실행 가능)

anon도 EXECUTE 권한은 있지만 로그인이 필요한 함수는 첫 검사에서 `AUTH_REQUIRED`를 돌려준다(02 1.3).

`complete_onboarding` `create_slot` `join_slot` `leave_slot` `issue_checkin_code` `check_in_with_code` `upsert_social_link` `remove_social_link` `set_social_sharing` `get_slot_social_links` `request_venue_slot` `cancel_venue_request` `legal_version`

`handle_new_user`는 `auth.users` 가입 트리거 함수라 EXECUTE가 열려 있어도 직접 부르면 실패한다(트리거로만 실행된다).

### 4.2 로그인 사용자 RPC (authenticated만)

`accept_legal` `am_i_operator` `list_my_blocks` `list_my_review_targets` `submit_review` `request_social_verification` `submit_social_verification` `save_store_host` `remove_store_host` `get_slot_host_store`(JT-312) `create_free_venue_slot` `get_slot_place_address`(JT-313)

### 4.3 서버 전용 (service role만)

앱 서버가 검증(서명, PIN, 운영자, 웹훅 서명 등)을 마친 뒤 부른다.

| 묶음 | 함수 |
|---|---|
| 체크인·혜택 | `perform_check_in` `redeem_benefit` |
| 인증 | `mark_social_verified` `verify_social_oauth` `start_identity_verification` `record_identity_decision` `is_trust_verified`(확인 배지) `can_host`(호스트 자격, D-21) `store_url_kind`(점포 주소 검사, JT-312) |
| 장소 요청 | `resolve_venue_request` `set_venue_request_contacting` |
| 운영자(5절) | `log_admin_action` `admin_set_report_status` `admin_set_user_suspension` `admin_cancel_slot` `admin_save_venue` `admin_save_curated_venue` `admin_rotate_venue_qr` `admin_set_staff_pin` `admin_save_benefit` `admin_save_hotel` `admin_rotate_hotel_code` `admin_replace_walk_times` `admin_resolve_social_verification` `admin_link_store` `admin_unlink_store` |
| 계정 | `delete_account` `legal_consent_outdated` |
| 이메일 | `claim_email_notifications` `finish_email_notification` `disable_email_notifications` `request_email_dispatch` `email_notification_types` |
| 운영 | `hit_rate_limit` `cron_health` `slot_maintenance` |
| 내부 도우미 | `refresh_slot_status` `promote_next_host` `late_cancel_penalty` `no_show_penalty` `reminder_lead` `review_window` `review_manner_delta` `benefit_text_valid` `new_hotel_code` `new_verification_code` `normalize_display_name` `manual_verification_platforms` `oauth_verification_platforms` |
| 트리거 함수 | `notifications_set_email_state` `participants_host_always_shares`(JT-311) `participants_sync_checked_in_count` `slots_guard_fixed_columns` `users_purge_identity_sessions` `users_close_store_on_delete`(JT-312) |

내부 도우미와 트리거 함수는 service role에 EXECUTE가 남아 있지만(Supabase 기본값) 앱은 부르지 않는다.

### 4.4 아무도 직접 실행할 수 없는 함수

바깥 함수가 확인(약관 버전, 탈퇴 여부)을 마친 뒤에만 부르는 본체다. service role도 실행할 수 없다.

`join_slot_core` `create_slot_core` `request_venue_slot_core` `admin_set_user_suspension_core`

## 5. 운영자 권한 방식 (D-3, JT-801)

- **판정:** `operators`에 `revoked_at IS NULL`인 행이 있으면 운영자다. 역할은 하나다(세분화 없음). 부여·회수 절차는 `09-operators.md`.
- **2단계 인증:** `/admin` 접근과 모든 운영자 Action은 세션이 `aal2`(TOTP)여야 한다. 순서는 로그인 → 운영자 → 2단계 인증(`src/lib/admin/access.ts`).
- **앱 가드:** `src/proxy.ts`가 `/admin`을 먼저 막고, 페이지와 Server Action·Route Handler는 `operatorSession()`/`runOperatorAction()`(`src/lib/admin/guard.ts`)으로 다시 확인한다. Server Action은 어느 주소로도 호출될 수 있으므로 proxy만 믿지 않는다.
- **DB 재확인:** 운영자 RPC는 모두 `p_operator`를 받고 함수 안에서 `operators`를 다시 확인한다(회수된 운영자면 거절, 01 G15). 실행 권한은 service role만이다(4.3).
- **감사 로그:** `runOperatorAction`이 성공·실패와 관계없이 `log_admin_action`으로 `admin_audit_log`에 남긴다(대상 id와 분류 값만, 개인정보·자유 입력 없음). 권한이 없어 실행하지 않은 시도는 서버 로그에만 남는다.
- **클라이언트에서 운영자 여부:** `am_i_operator()`(authenticated)만 쓴다. `operators` 표는 직접 읽을 수 없다.

## 6. 권한 회귀 테스트

| 파일 | 확인하는 것 |
|---|---|
| `supabase/tests/database/permissions_catalog.test.sql` | **카탈로그 스냅샷.** `public`의 모든 테이블·뷰(RLS 여부, anon·authenticated 테이블 GRANT), 컬럼 GRANT, RLS 정책(이름·동작), 모든 함수의 EXECUTE(anon·authenticated·service_role), `slot_roster` 컬럼, Realtime 게시 대상이 이 문서와 같은지. 새 테이블·정책·함수를 만들고 이 문서와 기대값을 고치지 않으면 실패한다 |
| `supabase/tests/database/permissions.test.sql` | **동작.** 실제 역할로 바꿔 비밀 테이블 0행, `slots`·`participants` 직접 쓰기 거부, 보호 컬럼 수정 거부, 서버 전용 함수 호출 거부, 타인 행 0행, 직접 쓰기 허용 경로(3.3)가 본인 행으로 묶이는지 |
| `tests/permissions-doc.test.ts` (Vitest) | 카탈로그 테스트의 기대값에 있는 테이블·함수 이름이 모두 이 문서에 적혀 있는지 |
| 각 기능의 pgTAP 파일 | 기능별 권한(예: `social_oauth.test.sql`의 service role 전용, `account_deletion.test.sql`의 실행 불가) |

**권한을 바꿀 때 순서:** 마이그레이션 → 이 문서의 해당 표 → `permissions_catalog.test.sql` 기대값 → 동작이 바뀌면 `permissions.test.sql`에 사례 추가 → `pnpm test:db`, `pnpm test`.

### 6.1 자동 권한 없음: 새 객체는 GRANT를 명시한다

로컬 Supabase는 `public`에 만든 테이블·함수·시퀀스에 `anon`·`authenticated`·`service_role` 권한을 자동으로 주지만, 원격(호스티드) 프로젝트는 그렇지 않다. 2026-12 스테이징에서는 테이블에 DELETE·TRUNCATE·REFERENCES·TRIGGER만 붙고 SELECT·INSERT·UPDATE는 없어서, 로컬에서 통과한 마이그레이션이 원격에서는 앱이 읽지도 쓰지도 못하는 상태가 됐다(P-4). 그래서 `20270108000000_explicit_api_grants.sql`이 세 역할의 권한을 모두 회수하고 이 문서의 권한을 다시 명시했으며, 로컬의 자동 권한도 껐다(`ALTER DEFAULT PRIVILEGES`). 이제 로컬과 원격이 같은 조건이다.

- **새 테이블·뷰:** 필요한 역할에 `GRANT SELECT …`(쓰기가 필요하면 INSERT·UPDATE·DELETE)를 마이그레이션에 쓴다. service role이 직접 읽고 쓰는 테이블은 service_role에도 GRANT한다. TRUNCATE·REFERENCES·TRIGGER는 주지 않는다.
- **새 함수:** PostgreSQL 기본값대로 PUBLIC 실행 권한이 붙는다. 지금처럼 `REVOKE ALL ON FUNCTION … FROM PUBLIC` 후 4절에 맞는 역할에만 GRANT한다(서버 전용이면 `service_role`만).
- **시퀀스:** 시퀀스가 붙은 테이블은 정의자 권한 함수만 INSERT하므로 API 역할에 시퀀스 권한을 주지 않는다.
- **확인:** `permissions_catalog.test.sql` 4a가 자동 권한이 꺼져 있는지, 앱이 쓰지 않는 권한(TRUNCATE·REFERENCES·TRIGGER, 시퀀스)이 없는지 확인한다. GRANT를 빠뜨리면 로컬 pgTAP·E2E에서 바로 권한 오류가 난다.

## 7. 알려진 점

| ID | 내용 | 상태 |
|---|---|---|
| P-1 | `slot_roster`가 모임의 공개 여부를 보지 않고 활성 참가 행을 모두 내서, 호스트·참가자만 보는 완료된 모임의 참가자도 누구나 읽을 수 있었고 `user_id`로 한 사람의 참여 이력을 모을 수 있었다 | **해결**: 행 범위를 `slots_read`와 같게 좁혔다(`20270107000000_slot_roster_scope.sql`, pgTAP `slot_roster_scope.test.sql`). 열린 모임은 그대로 누구나 본다(D-2) |
| P-2 | `slot_roster`에 쓰기 GRANT가 남아 있었다(Supabase 기본값, 조인 뷰라 실제로는 쓸 수 없음) | **해결**: 같은 마이그레이션에서 SELECT만 남겼다 |
| P-3 | 사용자 RPC(4.1)는 anon에도 EXECUTE가 있다. 함수 안의 `AUTH_REQUIRED`가 막는다 | 의도된 동작 |
| P-4 | 테이블 GRANT가 Supabase 로컬 기본값에 기대고 있어, 자동 권한이 다른 원격 프로젝트에서는 anon SELECT 19→1개, authenticated 21→3개, service_role 28→4개(INSERT·UPDATE 0개)로 줄었다(스테이징 pgTAP에서 발견) | **해결**: `20270108000000_explicit_api_grants.sql`이 권한을 명시하고 로컬 자동 권한을 껐다(6.1). 실제 권한은 이 문서와 같고 TRUNCATE·REFERENCES·TRIGGER·시퀀스 권한만 빠졌다 |
