# 09. 운영자 계정 운영 절차 (JT-801)

운영자 화면(`/admin`)에 들어갈 사람을 정하고 관리하는 절차다. 규칙과 구조는 `02-rpc-contract.md` 3.10을 따른다.

## 1. 규칙 요약

- 역할은 하나다. `operators`에 행이 있고 `revoked_at`이 비어 있으면 운영자다(D-3).
- 운영자는 로그인할 때마다 인증 앱(TOTP) 코드로 2단계 인증을 해야 `/admin`에 들어간다. 처음 들어오면 인증 앱 등록 화면이 나온다.
- 운영자 행동은 모두 `admin_audit_log`에 남는다. 기록은 고치거나 지울 수 없다(service role도 불가).
- 앱에는 운영자를 부여·회수하는 화면이 없다. 아래 SQL로만 한다.

## 2. 처음 배포할 때 (1회)

1. Supabase 대시보드 → Authentication → Multi-Factor에서 **TOTP(App Authenticator)** 의 등록과 검증을 켠다. 로컬은 `supabase/config.jsonc`의 `auth.mfa.totp`에 켜져 있다.
2. 마이그레이션 `20261222000000_operators.sql`이 적용됐는지 확인한다.
3. 첫 운영자를 아래 3절로 부여한다(`granted_by`는 비워 둔다).

## 3. 부여

운영자로 정할 사람이 먼저 앱에 한 번 로그인해 계정을 만들어야 한다. SQL 편집기(대시보드, postgres 권한)에서:

```sql
-- 이메일로 사용자 id를 찾는다(결과를 다른 곳에 옮겨 적지 않는다)
SELECT id FROM auth.users WHERE email = '<운영자 이메일>';

INSERT INTO operators (user_id, granted_by, note)
VALUES ('<사용자 id>', '<부여하는 운영자 id 또는 NULL>', '<사유: 예) 2027-01 파일럿 운영>')
ON CONFLICT (user_id) DO UPDATE SET revoked_at = NULL, granted_by = EXCLUDED.granted_by, note = EXCLUDED.note;
```

- `note`에는 개인정보(이름, 이메일, 연락처)를 넣지 않는다.
- 부여는 바로 반영된다. 이미 로그인한 사람도 다음 요청부터 `/admin`에 들어갈 수 있다(2단계 인증 후).

## 4. 회수

```sql
UPDATE operators SET revoked_at = NOW() WHERE user_id = '<사용자 id>';
```

- 다음 요청부터 `/admin`이 403이고, 운영자 Action도 막힌다. 열려 있던 화면에서 행동을 시도하면 `FORBIDDEN`이 나온다.
- 행을 지우지 않는다(누가 언제 부여·회수했는지 남긴다). 계정이 탈퇴로 지워지면 `operators` 행은 함께 지워지지만 감사 기록은 남는다.

## 5. 인증 앱을 잃어버렸을 때

본인 확인을 마친 뒤, 다른 운영자가 대시보드 → Authentication → Users에서 그 사용자의 MFA factor를 지운다(또는 SQL 편집기에서 `DELETE FROM auth.mfa_factors WHERE user_id = '<사용자 id>';`). 다음 로그인 때 등록 화면이 다시 나온다. 이 조치는 감사 로그에 자동으로 남지 않으므로 날짜와 사유를 운영 기록에 따로 적는다.

## 6. 감사 기록 보기

- 화면: `/admin` 첫 페이지의 "최근 운영 기록"(최근 50건).
- SQL: `SELECT created_at, operator_id, action, target_type, target_id, result, detail FROM admin_audit_log ORDER BY created_at DESC LIMIT 100;`
- 잘못된 코드 시도는 감사 기록에 남지 않는다(성공한 인증만 `session.mfa_verified`로 남는다).

## 7. 2단계 인증 시도 제한

- 화면의 코드 검증은 서버가 사용자별 5분 5회로 제한한다(`RATE_LIMITS.adminMfa`). 넘으면 "5분 뒤에 다시 시도" 문구가 나온다.
- 한계: 운영자 비밀번호(또는 이메일 OTP)로 이미 로그인한 공격자는 자기 토큰으로 Supabase Auth API를 직접 불러 이 제한을 건너뛸 수 있다. 로컬 Supabase Auth는 MFA 검증 횟수를 따로 제한하지 않았다. 배포 전에 원격 프로젝트의 Auth rate limit 설정을 확인하고, 요금제가 허용하면 Supabase Auth Hook(MFA verification attempt)으로 실패 횟수를 막는 것을 검토한다.

## 8. 신고 처리 (JT-802)

- 화면: `/admin/reports`. 기본 보기는 "처리할 신고"(new + reviewing, 오래된 순, 최대 100건). 사람 이름을 누르면 그 사용자가 신고했거나 신고당한 건만 본다.
- 상태: `new → reviewing → resolved | dismissed`. 단계를 건너뛸 수 있고, 종결한 건도 `reviewing`으로 되돌릴 수 있다. 같은 상태로는 바꿀 수 없다.
- 다른 운영자가 먼저 바꿨으면 "이미 다른 상태" 안내가 나온다. 새로 고침한 뒤 다시 판단한다.
- 처리 메모(500자 이내)는 운영자만 본다. 신고자에게는 처리 결과가 통지되지 않는다(정지는 9절, 모임 강제 취소는 JT-804).
- 모든 변경은 감사 기록에 `report.set_status`(이전·이후 상태, 메모 유무)로 남는다. 메모 본문은 감사 기록에 남지 않는다.

## 9. 사용자 정지·해제 (JT-803)

- 화면: 신고 큐·상세에서 사람 옆 "사용자 관리"를 누르거나, `/admin/users`에 전체 사용자 id를 넣는다(이름·이메일로는 찾지 않는다). `/admin/users`에는 정지 중인 사람이 최근 순으로 나온다.
- 신고 상세의 신고 대상에서 들어가면 그 신고가 정지 이력에 연결된다.
- 정지에는 사유가 필수다(500자 이내, 운영자만 본다). 당사자에게는 사유도 정지 사실도 알리지 않는다. 앱에서는 "지금은 모임에 참여하거나 열 수 없어요" 안내만 보인다. 문의가 오면 본인 확인 후 운영 채널로 답한다.
- 정지하면 아직 시작하지 않은 모임에서 바로 빠진다. 호스트인 모임은 먼저 합류한 게스트가 이어받고(그 게스트에게 알림), 게스트가 없으면 취소된다. 늦은 취소 패널티는 없다. 화면의 "예정된 모임"에서 영향을 미리 확인한다. 이미 시작한 모임은 그대로이므로 현장 문제는 별도로 처리한다.
- 처리 중인 장소 요청은 자동으로 정리되지 않는다. 필요하면 요청을 거절한다.
- 해제에도 사유가 필수다. 빠진 모임은 되돌아오지 않는다.
- 자기 자신은 정지할 수 없다. 운영자를 정지해도 운영자 권한은 그대로이므로, 필요하면 권한도 회수한다(4절).
- 모든 정지·해제는 감사 기록 `user.suspend`·`user.unsuspend`와 정지 이력(`user_suspensions`)에 남는다.
