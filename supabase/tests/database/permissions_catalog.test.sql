-- JT-007 권한 카탈로그 스냅샷 (pgTAP). docs/03-permissions.md의 표와 같은 값이다.
-- 새 테이블·뷰·정책·함수를 만들거나 GRANT를 바꾸면 이 기대값과 03 문서를 함께 고친다(03 6절).
-- 동작 확인(실제 역할로 읽기·쓰기)은 permissions.test.sql이 맡는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- 권한 문자열: DELETE,INSERT,SELECT,UPDATE 중 가진 것을 알파벳 순으로 쉼표로 잇는다(없으면 빈 문자열)
CREATE FUNCTION pg_temp.privs(p_role TEXT, p_rel OID) RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT coalesce(string_agg(p, ',' ORDER BY p), '')
    FROM unnest(ARRAY['DELETE','INSERT','SELECT','UPDATE']) p
   WHERE has_table_privilege(p_role, p_rel, p)
$$;

-- ---------------------------------------------------------------------
-- 1. 테이블·뷰: 종류, RLS, anon·authenticated·service_role 테이블 권한 (03 3.1)
-- ---------------------------------------------------------------------
SELECT set_eq(
  $$SELECT c.relname::TEXT AS name, c.relkind::TEXT AS kind, c.relrowsecurity AS rls,
           pg_temp.privs('anon', c.oid) AS anon, pg_temp.privs('authenticated', c.oid) AS authenticated,
           pg_temp.privs('service_role', c.oid) AS service_role
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')$$,
  $$VALUES
  ('activity_categories', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('admin_audit_log', 'r', TRUE, '', '', 'SELECT'),
  ('areas', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('benefit_redemptions', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('blocks', 'r', TRUE, 'SELECT', 'DELETE,INSERT,SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('cron_monitors', 'r', TRUE, '', '', 'DELETE,INSERT,SELECT,UPDATE'),
  ('hotels', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('identity_verification_sessions', 'r', TRUE, '', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('identity_verifications', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('notifications', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('operators', 'r', TRUE, '', '', 'DELETE,INSERT,SELECT,UPDATE'),
  ('participants', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('rate_limits', 'r', TRUE, '', '', 'DELETE,INSERT,SELECT,UPDATE'),
  ('reports', 'r', TRUE, '', '', 'DELETE,INSERT,SELECT,UPDATE'),
  ('reviews', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('slot_cancellations', 'r', TRUE, '', '', 'SELECT'),
  ('slot_checkin_codes', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('slot_roster', 'v', FALSE, 'SELECT', 'SELECT', 'SELECT'),
  ('slots', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('social_links', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('social_verification_requests', 'r', TRUE, '', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('store_hosts', 'r', TRUE, '', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('user_added_places', 'r', TRUE, '', '', 'DELETE,INSERT,SELECT,UPDATE'),
  ('user_suspensions', 'r', TRUE, '', '', 'SELECT'),
  ('users', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('venue_benefits', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('venue_requests', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('venue_secrets', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('venue_walk_times', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE'),
  ('venues', 'r', TRUE, 'SELECT', 'SELECT', 'DELETE,INSERT,SELECT,UPDATE')$$,
  '테이블·뷰의 RLS와 테이블 권한이 03 3.1과 같다');

SELECT ok(bool_and(c.relrowsecurity), '모든 테이블의 RLS가 켜져 있다(기본 거부)')
  FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p');

-- ---------------------------------------------------------------------
-- 2. 컬럼 단위 GRANT: 테이블 전체 권한이 없는데 일부 컬럼만 허용한 곳 (03 3.2)
-- ---------------------------------------------------------------------
SELECT set_eq(
  $$SELECT c.relname::TEXT AS name, r.role AS grantee, p.priv AS privilege,
           string_agg(a.attname::TEXT, ',' ORDER BY a.attname) AS columns
      FROM pg_class c
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
      CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE')) p(priv)
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
       AND NOT has_table_privilege(r.role, c.oid, p.priv)
       AND has_column_privilege(r.role, c.oid, a.attnum, p.priv)
     GROUP BY 1, 2, 3$$,
  $$VALUES
  ('notifications', 'authenticated', 'UPDATE', 'read_at'),
  ('reports', 'authenticated', 'INSERT', 'detail,reason,reporter_id,slot_id,target_user_id'),
  ('reports', 'authenticated', 'SELECT', 'created_at,detail,id,reason,reporter_id,slot_id,status,target_user_id'),
  ('users', 'authenticated', 'UPDATE', 'avatar_url,current_hotel_id,display_name,email_notifications,languages,locale')$$,
  '컬럼 GRANT가 03 3.2와 같다');

-- ---------------------------------------------------------------------
-- 3. RLS 정책: 이름과 동작 (03 3.1, 3.3)
-- ---------------------------------------------------------------------
SELECT set_eq(
  $$SELECT tablename::TEXT, policyname::TEXT, cmd::TEXT FROM pg_policies WHERE schemaname = 'public'$$,
  $$VALUES
  ('activity_categories', 'read_all', 'SELECT'),
  ('areas', 'read_all', 'SELECT'),
  ('benefit_redemptions', 'redemptions_select_own', 'SELECT'),
  ('blocks', 'blocks_own', 'ALL'),
  ('hotels', 'read_all', 'SELECT'),
  ('identity_verification_sessions', 'identity_sessions_select_own', 'SELECT'),
  ('identity_verifications', 'identity_select_own', 'SELECT'),
  ('notifications', 'notif_select_own', 'SELECT'),
  ('notifications', 'notif_update_own', 'UPDATE'),
  ('participants', 'participants_select_own', 'SELECT'),
  ('reports', 'reports_insert_own', 'INSERT'),
  ('reports', 'reports_select_own', 'SELECT'),
  ('reviews', 'reviews_select_reviewer', 'SELECT'),
  ('slots', 'slots_read', 'SELECT'),
  ('social_links', 'social_select_own', 'SELECT'),
  ('social_verification_requests', 'social_verification_select_own', 'SELECT'),
  ('store_hosts', 'store_hosts_select_own', 'SELECT'),
  ('users', 'users_select_own', 'SELECT'),
  ('users', 'users_update_own', 'UPDATE'),
  ('venue_benefits', 'read_all', 'SELECT'),
  ('venue_requests', 'venue_requests_select_own', 'SELECT'),
  ('venue_walk_times', 'read_all', 'SELECT'),
  ('venues', 'read_all', 'SELECT'),
  ('venues', 'read_own_store', 'SELECT')$$,
  'RLS 정책이 03과 같다');

-- 비밀 테이블에는 정책이 없다(불변식 10)
SELECT is_empty(
  $$SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('venue_secrets', 'slot_checkin_codes')$$,
  '비밀 테이블에는 정책이 없다');

-- ---------------------------------------------------------------------
-- 4. 함수 EXECUTE: anon·authenticated·service_role 순서로 1/0 (03 4절)
--    확장(pgtap 등)이 만든 함수는 제외
-- ---------------------------------------------------------------------
SELECT set_eq(
  $$SELECT p.oid::regprocedure::TEXT,
           has_function_privilege('anon', p.oid, 'EXECUTE')::INT::TEXT
           || has_function_privilege('authenticated', p.oid, 'EXECUTE')::INT::TEXT
           || has_function_privilege('service_role', p.oid, 'EXECUTE')::INT::TEXT
      FROM pg_proc p
      LEFT JOIN pg_depend d ON d.objid = p.oid AND d.deptype = 'e'
     WHERE p.pronamespace = 'public'::regnamespace AND d.objid IS NULL$$,
  $$VALUES
  ('get_slot_host_store(uuid)', '011'),
  ('get_slot_place_address(uuid)', '011'),
  ('create_free_venue_slot(text,text,text,text,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean)', '011'),
  ('remove_store_host()', '011'),
  ('save_store_host(text,text,text,text,text)', '011'),
  ('store_url_kind(text)', '001'),
  ('users_close_store_on_delete()', '001'),
  ('accept_legal(boolean,boolean)', '011'),
  ('admin_cancel_slot(uuid,uuid,text,text,uuid)', '001'),
  ('admin_replace_walk_times(uuid,uuid,jsonb)', '001'),
  ('admin_resolve_social_verification(uuid,uuid,text,text)', '001'),
  ('admin_rotate_hotel_code(uuid,uuid)', '001'),
  ('admin_rotate_venue_qr(uuid,uuid)', '001'),
  ('admin_save_benefit(uuid,uuid,jsonb,integer,boolean,timestamp with time zone,timestamp with time zone,uuid)', '001'),
  ('admin_save_curated_venue(uuid,text,text,text,text,text,double precision,double precision,text,boolean,integer,boolean,uuid)', '001'),
  ('admin_link_store(uuid,uuid,uuid)', '001'),
  ('admin_save_hotel(uuid,text,text,text,double precision,double precision,boolean,uuid)', '001'),
  ('admin_unlink_store(uuid,uuid)', '001'),
  ('admin_save_venue(uuid,text,text,text,text,text,double precision,double precision,text,integer,boolean,uuid)', '001'),
  ('admin_set_report_status(uuid,uuid,text,text,text)', '001'),
  ('admin_set_staff_pin(uuid,uuid,text)', '001'),
  ('admin_set_user_suspension_core(uuid,uuid,boolean,text,uuid)', '000'),
  ('admin_set_user_suspension(uuid,uuid,boolean,text,uuid)', '001'),
  ('am_i_operator()', '011'),
  ('benefit_text_valid(jsonb)', '001'),
  ('cancel_venue_request(uuid)', '111'),
  ('check_in_with_code(uuid,text)', '111'),
  ('claim_email_notifications(integer)', '001'),
  ('complete_onboarding(text,text,text,text[],boolean,boolean,boolean,text)', '111'),
  ('can_host(uuid)', '001'),
  ('create_slot_core(text,uuid,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean)', '000'),
  ('create_slot(text,uuid,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean)', '111'),
  ('cron_health()', '001'),
  ('delete_account(uuid)', '001'),
  ('disable_email_notifications(uuid)', '001'),
  ('email_notification_types()', '001'),
  ('finish_email_notification(uuid,boolean)', '001'),
  ('get_slot_social_links(uuid)', '111'),
  ('handle_new_user()', '111'),
  ('hit_rate_limit(text,integer,integer)', '001'),
  ('is_trust_verified(uuid)', '001'),
  ('issue_checkin_code(uuid)', '111'),
  ('join_slot_core(uuid,boolean,boolean)', '000'),
  ('join_slot(uuid,boolean,boolean)', '111'),
  ('late_cancel_penalty()', '001'),
  ('leave_slot(uuid)', '111'),
  ('legal_consent_outdated(uuid)', '001'),
  ('legal_version()', '111'),
  ('list_my_blocks()', '011'),
  ('list_my_review_targets()', '011'),
  ('log_admin_action(uuid,text,text,text,text,jsonb)', '001'),
  ('manual_verification_platforms()', '001'),
  ('mark_social_verified(uuid,text,text)', '001'),
  ('new_hotel_code()', '001'),
  ('new_verification_code()', '001'),
  ('no_show_penalty()', '001'),
  ('normalize_display_name(text)', '001'),
  ('notifications_set_email_state()', '001'),
  ('oauth_verification_platforms()', '001'),
  ('participants_host_always_shares()', '001'),
  ('participants_sync_checked_in_count()', '001'),
  ('perform_check_in(uuid,uuid)', '001'),
  ('promote_next_host(uuid)', '001'),
  ('record_identity_decision(text,text,text)', '001'),
  ('redeem_benefit(uuid)', '001'),
  ('refresh_slot_status(uuid)', '001'),
  ('reminder_lead()', '001'),
  ('remove_social_link(text)', '111'),
  ('request_email_dispatch()', '001'),
  ('request_social_verification(text)', '011'),
  ('request_venue_slot_core(text,text,text,text,timestamp with time zone,integer,text)', '000'),
  ('request_venue_slot(text,text,text,text,timestamp with time zone,integer,text)', '111'),
  ('resolve_venue_request(uuid,uuid,text,uuid,timestamp with time zone,timestamp with time zone,integer,text)', '001'),
  ('review_manner_delta(integer)', '001'),
  ('review_window()', '001'),
  ('set_social_sharing(uuid,boolean)', '111'),
  ('set_venue_request_contacting(uuid,uuid)', '001'),
  ('slot_maintenance()', '001'),
  ('slots_guard_fixed_columns()', '001'),
  ('start_identity_verification(uuid,text,text)', '001'),
  ('submit_review(uuid,jsonb)', '011'),
  ('submit_social_verification(uuid)', '011'),
  ('upsert_social_link(text,text,boolean)', '111'),
  ('users_purge_identity_sessions()', '001'),
  ('verify_social_oauth(uuid,text,text)', '001')$$,
  '함수 실행 권한이 03 4절과 같다');

-- ---------------------------------------------------------------------
-- 4a. 자동 권한 없음 (03 6절): 원격 프로젝트와 같은 조건에서 테스트한다.
--     postgres가 public에 새로 만드는 객체는 API 역할에 아무 권한도 받지 않고, 앱이 쓰지 않는 권한도 없다
-- ---------------------------------------------------------------------
SELECT is_empty(
  $$SELECT d.defaclobjtype, x.grantee::regrole::TEXT
      FROM pg_default_acl d, aclexplode(d.defaclacl) x
     WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace
       AND x.grantee::regrole::TEXT IN ('anon', 'authenticated', 'service_role')$$,
  'public 새 객체에 API 역할 자동 권한이 없다');

SELECT is_empty(
  $$SELECT c.relname, r.role, p.priv
      FROM pg_class c
      CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) r(role)
      CROSS JOIN (VALUES ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','p')
       AND has_table_privilege(r.role, c.oid, p.priv)$$,
  'API 역할에 TRUNCATE·REFERENCES·TRIGGER가 없다');

SELECT is_empty(
  $$SELECT c.relname, r.role
      FROM pg_class c
      CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) r(role)
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
       AND (has_sequence_privilege(r.role, c.oid, 'USAGE') OR has_sequence_privilege(r.role, c.oid, 'UPDATE'))$$,
  'API 역할에 시퀀스 권한이 없다(정의자 권한 함수만 INSERT)');

-- ---------------------------------------------------------------------
-- 5. 타인 정보 창구: slot_roster 컬럼 (03 3.4)
-- ---------------------------------------------------------------------
SELECT columns_are('public', 'slot_roster', ARRAY[
  'slot_id', 'role', 'status', 'user_id', 'first_name', 'nationality', 'age_group', 'gender',
  'verified_visits', 'shares_social', 'sns_verified', 'id_verified', 'store_partner'
], 'slot_roster는 03 3.4의 컬럼만 낸다');

-- ---------------------------------------------------------------------
-- 6. Realtime 게시 대상 (03 3.5)
-- ---------------------------------------------------------------------
SELECT set_eq(
  $$SELECT tablename::TEXT FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public'$$,
  $$VALUES ('slots'), ('notifications')$$,
  'Realtime은 slots와 notifications만 게시한다');

SELECT * FROM finish();
ROLLBACK;
