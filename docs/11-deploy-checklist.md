# 11. 배포 체크리스트 (파일럿)

02·08·09·10에 흩어진 배포 작업을 순서대로 모은 것이다. 각 항목의 근거와 자세한 설명은 괄호 안의 문서를 본다.
처음 한 번은 **스테이징에서 끝까지 해 보고** 같은 순서로 운영에 적용한다.

**지킬 것**
- 스테이징과 운영은 서로 다른 Supabase 프로젝트로 둔다. 스테이징에서 pgTAP를 돌리고, 운영 DB에서는 돌리지 않는다(10 5절).
- 운영·스테이징 DB에 `supabase/seed.sql`(가상 매장)을 넣지 않는다. 실제 매장·숙소는 운영자 화면으로 입력한다.
- 비밀값(서비스 키, 연결 문자열, 각종 SECRET)은 대시보드나 환경변수 설정 화면에만 넣는다. 채팅·문서·커밋·이슈에 붙여 넣지 않는다.
- 운영자 이메일 등 개인정보를 운영 기록이나 SQL 주석에 남기지 않는다(09 3절).

기준: 마이그레이션 35개(`20261217000000` ~ `20270114000000`). 새 프로젝트에는 35개가 모두 적용된다. 이미 일부가 적용된 프로젝트는 1-2의 `--dry-run`으로 남은 것을 확인한다(2027-01-02 스테이징: `20270113000000`까지 34개 적용, `20270114000000`(점포 제휴 장소 연결, JT-312b) 남음).

---

## 1. Supabase (스테이징 → 운영, 프로젝트마다)

### 1-1. 준비
- [ ] 프로젝트 생성(지역은 서울 가까운 곳), 요금제 확인(백업·PITR은 4절).
- [ ] 로컬에서 CLI로 연결: `pnpm exec supabase link --project-ref <프로젝트 ref>` (비밀번호는 프롬프트에 입력)

### 1-2. 마이그레이션
- [ ] 미리 보기: `pnpm exec supabase db push --dry-run` → 적용될 파일 목록이 위 기준과 맞는지 본다.
- [ ] 적용: `pnpm exec supabase db push` (시드를 넣는 옵션은 쓰지 않는다)
- [ ] 권한 확인: 원격 프로젝트는 로컬과 자동 권한이 달라서 `20270108000000_explicit_api_grants.sql`이 권한을 명시한다(03 6.1). 적용 뒤 `SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','v') AND has_table_privilege('anon', oid, 'SELECT');`가 19인지 본다(`information_schema.role_table_grants`는 접속한 역할에 따라 0으로 보일 수 있어 쓰지 않는다). 마지막 확인은 5절의 pgTAP(`permissions_catalog`)이다.
- [ ] 확장 확인(마이그레이션이 켠다): `btree_gist`, `pg_net`, `pg_cron`. 대시보드 Database → Extensions에서 켜져 있는지 본다.
- [ ] 잡 확인: `SELECT jobname, schedule, active FROM cron.job;` → `jt-slot-maintenance` `jt-email-dispatch` `jt-cron-history-purge` (02 3.9)
- [ ] Realtime: `slots`, `notifications`가 `supabase_realtime` 발행에 있는지(Database → Publications, baseline이 추가한다).
- [ ] 앱 타입과 원격 스키마가 같은지: `pnpm exec supabase gen types typescript --linked --schema public > remote-types.ts` 후 `src/types/database.ts`와 비교하고(차이가 없어야 한다) 임시 파일은 지운다.

### 1-3. Auth
로컬 설정(`supabase/config.jsonc`)은 원격에 자동으로 반영되지 않는다. 대시보드에서 같은 값으로 맞춘다.
- [ ] URL Configuration: Site URL = `APP_URL`, Redirect URLs에 `<APP_URL>/api/auth/callback`(04 S1 OAuth 복귀). 스테이징은 스테이징 주소.
- [ ] 이메일 OTP: 코드 6자리, 만료 3600초. 이메일 템플릿 Magic Link·Confirm signup의 제목 "Your JoinTable sign-in code", 본문은 `supabase/templates/otp.html`과 같게.
- [ ] 이메일 발송(SMTP): Supabase 기본 발송은 시간당 한도가 작아 파일럿에 부족할 수 있다. 사용자 지정 SMTP(예: 알림 메일과 같은 Resend 도메인)를 설정하고, Rate Limits의 이메일 발송 한도를 함께 올린다.
- [ ] 로그인 제공자: Google, Apple 켜기. 각 콘솔에 Supabase 콜백 주소(`https://<프로젝트>.supabase.co/auth/v1/callback`)를 등록한다.
- [ ] Apple 숨긴 이메일 전달: Apple Developer의 Sign in with Apple for Email Communication에 보내는 도메인과 `EMAIL_FROM`을 등록(02 3.8 4번).
- [ ] MFA: Multi-Factor에서 TOTP 등록·검증 켜기(09 2절).
- [ ] Rate Limits: OTP 확인·토큰 발급 한도를 확인한다. 요금제가 허용하면 MFA verification attempt Auth Hook으로 실패 횟수를 막는 것을 검토(09 7절).

### 1-4. Vault (이메일 크론)
앱 배포(2절)로 주소가 정해진 뒤 넣는다. SQL 편집기에서(02 3.8 2번):
- [ ] `SELECT vault.create_secret('https://<앱 주소>/api/cron/email', 'email_dispatch_url');`
- [ ] `SELECT vault.create_secret('<EMAIL_CRON_SECRET과 같은 값>', 'email_cron_secret');`
넣기 전에는 이메일 잡이 1분마다 빈 실행만 한다.

---

## 2. 앱 서버 (Vercel)

- [ ] 프로젝트 연결, 빌드 명령 `pnpm build`. Production은 운영 Supabase, Preview는 스테이징 Supabase 값을 쓴다.
- [ ] 환경변수(`.env.example`과 같은 이름). `NEXT_PUBLIC_`은 아래 두 개뿐이다.

| 이름 | 공개 | 값 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 공개 | 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 공개 | anon 키 |
| `SUPABASE_SERVICE_ROLE_KEY` | 서버 | service role 키 |
| `APP_URL` | 서버 | 공개 앱 주소, 끝 `/` 없이. 메일 링크와 숙소 로비 QR이 이 주소를 가리킨다 |
| `RESEND_API_KEY` `EMAIL_FROM` | 서버 | Resend 키와 인증한 도메인의 보내는 주소(02 3.8 1번) |
| `EMAIL_CRON_SECRET` | 서버 | 긴 무작위 문자열. Vault `email_cron_secret`과 같은 값 |
| `EMAIL_LINK_SECRET` | 서버 | 긴 무작위 문자열(수신 거부 링크 서명) |
| `CRON_HEALTH_SECRET` | 서버 | 긴 무작위 문자열(크론 감시) |
| `SUPPORT_EMAIL` | 서버 | 고객지원 주소(비우면 안내 문구만) |
| `VERIFF_API_KEY` `VERIFF_SHARED_SECRET` `VERIFF_BASE_URL` | 서버 | Veriff Customer Portal의 API 키, 공유 비밀값(웹훅 서명), Base URL(JT-504). 하나라도 비면 신분증 인증 버튼이 없다 |
| `X_CLIENT_ID` `X_CLIENT_SECRET` | 서버 | X OAuth 2.0 Client ID·Secret(JT-503). 비우면 "Verify with X" 버튼이 없고 코드 인증만 쓴다 |

- 무작위 문자열은 예: `openssl rand -base64 48`. 스테이징과 운영은 서로 다른 값을 쓴다.
- 이메일 값이 하나라도 비면 메일을 보내지 않는다. `APP_URL`이 없으면 로비 QR을 만들 수 없다.
- [ ] X 개발자 포털(JT-503, D-6): 앱을 만들고 User authentication settings에서 OAuth 2.0을 켠다. 앱 종류는 Web App(Confidential client), 권한은 Read, Callback URI에 `<APP_URL>/api/social/oauth/x/callback`, Website URL에 `APP_URL`. 스테이징은 따로 앱을 만들거나 스테이징 주소를 함께 등록한다. `GET /2/users/me`를 쓸 수 있는 요금제(접근 등급)인지 확인한다.
- [ ] Veriff(JT-504, D-5): Customer Portal에서 통합(Integration)을 만들고 결정 웹훅 주소 `<APP_URL>/api/identity/veriff/webhook`을 등록한다. 스테이징은 테스트 통합(따로 키)을 쓴다. 허용 문서(여권·신분증)와 셀피(liveness) 설정을 확인하고, 테스트 통합으로 승인·거절·다시 찍기 결정이 화면에 반영되는지 본다. 데이터 처리 계약(DPA)과 데이터 보관 지역은 법무와 함께 확인한다.
- [ ] Resend 요금제의 발송 한도(하루·월)를 확인한다. 확정 모임 참가자는 확정, 리마인더(I-7) 등 모임당 2~3통을 받는다. 보내는 도메인 인증(SPF·DKIM)도 확인한다.
- [ ] 배포할 커밋의 CI(`.github/workflows/ci.yml`: lint, typecheck, Vitest, build, 번들 검사, pgTAP 시드 있음·없음, 타입 최신 여부)가 통과했는지 GitHub Actions에서 확인한다. E2E는 PR CI에 없고 main 머지 때 `.github/workflows/e2e.yml`(E2E 워크플로)이 돈다. 배포할 커밋의 E2E 실행이 통과했는지 확인하고, 없거나 실패했으면 Actions 화면의 "Run workflow"로 다시 돌린다(실패하면 `e2e-test-results` 아티팩트에 실패 화면 설명이 남는다).

---

## 3. 배포 직후

- [ ] Vault 값 넣기(1-4).
- [ ] 첫 운영자 부여: 운영자가 앱에 한 번 로그인 → SQL로 `operators`에 추가(`granted_by` 비움) → `/admin`에서 인증 앱 등록(09 2·3절).
- [ ] 크론 감시: 배포 5분 뒤 `GET <APP_URL>/api/health/cron`(헤더 `Authorization: Bearer <CRON_HEALTH_SECRET>`)이 200인지 본다. 그 뒤 외부 업타임 모니터에 5분 간격으로 등록, 200이 아니면 알림(02 3.9).
- [ ] 오류 알림: Vercel 알림 또는 로그 드레인으로 서버 오류율과 `audit write failed` 로그에 알림을 건다(08 4절).
- [ ] 장소 입력(운영자 화면): 제휴 장소, 혜택(en·ko), 직원 PIN(혜택이 있는 장소는 필수), 테이블 QR 인쇄(09 11절). 숙소와 로비 QR 인쇄(09 12절).
- [ ] 숙소→장소 도보 시간: 숙소 화면의 "Walk times"에서 CSV로 넣는다(09 12절, JT-808). 비어 있으면 카드에 도보 시간이 안 보일 뿐이다.

---

## 4. 백업

- [ ] 요금제의 일일 백업이 켜져 있는지 대시보드 Database → Backups에서 확인. 필요하면 PITR.
- [ ] 복원 연습을 한 번 한다(스테이징이나 새 프로젝트로 복원해 앱이 붙는지 확인).

---

## 5. 스테이징 회귀 테스트 (운영 반영 전)

- [ ] pgTAP: 연결 문자열을 셸 환경변수에 넣고(화면·기록에 남기지 않음) `pnpm exec supabase test db --db-url "$STAGING_DB_URL"`. 시드 없이 돌도록 되어 있다. `rpc_concurrency`는 dblink 재접속이 안 되면 SKIP으로 보고된다(10 5절).
- [ ] 수동 점검(스테이징 앱, 휴대폰 브라우저):
  - 숙소 로비 QR로 들어오기 → 이메일 OTP 로그인(메일 도착 시간 확인) → 온보딩
  - Google, Apple 로그인 각 1회
  - 모임 열기 → 다른 계정으로 합류 → 확정 알림(인앱·이메일), 이메일의 수신 거부 링크
  - 테이블 QR 체크인 → 혜택 열림 → 직원 PIN으로 사용 처리
  - 호스트 코드 체크인(비제휴 장소 모임)
  - 운영자: 2단계 인증, 신고 처리, 장소·숙소 화면, 감사 기록
  - `/api/health/cron` 200

---

## 6. 기록

배포마다 운영 기록에 남긴다: 날짜, 배포 커밋, 마지막으로 적용한 마이그레이션 파일 이름, 바꾼 환경변수 이름(값은 적지 않음), 확인한 사람.
