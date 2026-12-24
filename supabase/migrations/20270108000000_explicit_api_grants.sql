-- API 역할(anon, authenticated, service_role)의 public 권한을 기본 권한에 기대지 않고 명시한다.
--
-- 왜: 로컬 Supabase는 public에 새 테이블·함수·시퀀스를 만들면 세 역할에 모든 권한을 자동으로 주고,
-- 지금까지의 마이그레이션은 그 위에서 필요 없는 것만 회수했다. 원격(호스티드) 프로젝트는 자동 권한이
-- 다르다(2026-12 스테이징: 테이블은 DELETE·TRUNCATE·REFERENCES·TRIGGER만, SELECT·INSERT·UPDATE 없음).
-- 그래서 같은 마이그레이션이 원격에서는 앱이 읽지도 쓰지도 못하는 상태가 됐다.
--
-- 무엇을: 세 역할의 public 권한을 모두 회수한 뒤, docs/03 3.1·3.2·4절과 permissions_catalog 테스트가
-- 고정한 권한을 그대로 다시 준다(동작은 바뀌지 않는다). 앱이 쓰지 않는 TRUNCATE·REFERENCES·TRIGGER와
-- 시퀀스 권한은 주지 않는다(시퀀스가 붙은 테이블은 정의자 권한 함수만 INSERT한다).
-- PUBLIC에 준 함수 실행 권한과 확장(btree_gist, pg_net)이 만든 함수는 건드리지 않는다.
--
-- 앞으로: 로컬의 자동 권한도 끈다(맨 아래). 새 테이블·뷰·함수는 이 파일처럼 필요한 GRANT를 마이그레이션에
-- 직접 쓰고, permissions_catalog 테스트와 docs/03을 함께 고친다(03 6절). 빠뜨리면 로컬 테스트에서 바로 실패한다.

-- 1. 회수
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE ALL ON FUNCTION
  public.accept_legal(boolean,boolean),
  public.admin_cancel_slot(uuid,uuid,text,text,uuid),
  public.admin_replace_walk_times(uuid,uuid,jsonb),
  public.admin_resolve_social_verification(uuid,uuid,text,text),
  public.admin_rotate_hotel_code(uuid,uuid),
  public.admin_rotate_venue_qr(uuid,uuid),
  public.admin_save_benefit(uuid,uuid,jsonb,integer,boolean,timestamp with time zone,timestamp with time zone,uuid),
  public.admin_save_curated_venue(uuid,text,text,text,text,text,double precision,double precision,text,boolean,integer,boolean,uuid),
  public.admin_save_hotel(uuid,text,text,text,double precision,double precision,boolean,uuid),
  public.admin_save_venue(uuid,text,text,text,text,text,double precision,double precision,text,integer,boolean,uuid),
  public.admin_set_report_status(uuid,uuid,text,text,text),
  public.admin_set_staff_pin(uuid,uuid,text),
  public.admin_set_user_suspension_core(uuid,uuid,boolean,text,uuid),
  public.admin_set_user_suspension(uuid,uuid,boolean,text,uuid),
  public.am_i_operator(),
  public.benefit_text_valid(jsonb),
  public.cancel_venue_request(uuid),
  public.check_in_with_code(uuid,text),
  public.claim_email_notifications(integer),
  public.complete_onboarding(text,text,text,text[],boolean,boolean,boolean),
  public.create_slot_core(text,uuid,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean),
  public.create_slot(text,uuid,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean),
  public.cron_health(),
  public.delete_account(uuid),
  public.disable_email_notifications(uuid),
  public.email_notification_types(),
  public.finish_email_notification(uuid,boolean),
  public.get_slot_social_links(uuid),
  public.handle_new_user(),
  public.hit_rate_limit(text,integer,integer),
  public.is_trust_verified(uuid),
  public.issue_checkin_code(uuid),
  public.join_slot_core(uuid,boolean,boolean),
  public.join_slot(uuid,boolean,boolean),
  public.late_cancel_penalty(),
  public.leave_slot(uuid),
  public.legal_consent_outdated(uuid),
  public.legal_version(),
  public.list_my_blocks(),
  public.list_my_review_targets(),
  public.log_admin_action(uuid,text,text,text,text,jsonb),
  public.manual_verification_platforms(),
  public.mark_social_verified(uuid,text,text),
  public.new_hotel_code(),
  public.new_verification_code(),
  public.normalize_display_name(text),
  public.notifications_set_email_state(),
  public.oauth_verification_platforms(),
  public.participants_sync_checked_in_count(),
  public.perform_check_in(uuid,uuid),
  public.promote_next_host(uuid),
  public.record_identity_decision(text,text,text),
  public.redeem_benefit(uuid),
  public.refresh_slot_status(uuid),
  public.reminder_lead(),
  public.remove_social_link(text),
  public.request_email_dispatch(),
  public.request_social_verification(text),
  public.request_venue_slot_core(text,text,text,text,timestamp with time zone,integer,text),
  public.request_venue_slot(text,text,text,text,timestamp with time zone,integer,text),
  public.resolve_venue_request(uuid,uuid,text,uuid,timestamp with time zone,timestamp with time zone,integer,text),
  public.review_manner_delta(integer),
  public.review_window(),
  public.set_social_sharing(uuid,boolean),
  public.set_venue_request_contacting(uuid,uuid),
  public.slot_maintenance(),
  public.slots_guard_fixed_columns(),
  public.start_identity_verification(uuid,text,text),
  public.submit_review(uuid,jsonb),
  public.submit_social_verification(uuid),
  public.upsert_social_link(text,text,boolean),
  public.users_purge_identity_sessions(),
  public.verify_social_oauth(uuid,text,text)
FROM anon, authenticated, service_role;

-- 2. 테이블·뷰 (03 3.1)
GRANT SELECT ON TABLE
  public.activity_categories,
  public.areas,
  public.benefit_redemptions,
  public.blocks,
  public.hotels,
  public.identity_verifications,
  public.notifications,
  public.participants,
  public.reviews,
  public.slot_checkin_codes,
  public.slot_roster,
  public.slots,
  public.social_links,
  public.users,
  public.venue_benefits,
  public.venue_requests,
  public.venue_secrets,
  public.venue_walk_times,
  public.venues
TO anon;
GRANT SELECT ON TABLE
  public.activity_categories,
  public.areas,
  public.benefit_redemptions,
  public.hotels,
  public.identity_verification_sessions,
  public.identity_verifications,
  public.notifications,
  public.participants,
  public.reviews,
  public.slot_checkin_codes,
  public.slot_roster,
  public.slots,
  public.social_links,
  public.social_verification_requests,
  public.users,
  public.venue_benefits,
  public.venue_requests,
  public.venue_secrets,
  public.venue_walk_times,
  public.venues
TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE
  public.blocks
TO authenticated;
GRANT SELECT ON TABLE
  public.admin_audit_log,
  public.slot_cancellations,
  public.slot_roster,
  public.user_suspensions
TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.activity_categories,
  public.areas,
  public.benefit_redemptions,
  public.blocks,
  public.cron_monitors,
  public.hotels,
  public.identity_verification_sessions,
  public.identity_verifications,
  public.notifications,
  public.operators,
  public.participants,
  public.rate_limits,
  public.reports,
  public.reviews,
  public.slot_checkin_codes,
  public.slots,
  public.social_links,
  public.social_verification_requests,
  public.users,
  public.venue_benefits,
  public.venue_requests,
  public.venue_secrets,
  public.venue_walk_times,
  public.venues
TO service_role;

-- 3. 컬럼 단위 (03 3.2)
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;
GRANT INSERT (reporter_id, target_user_id, slot_id, reason, detail) ON TABLE public.reports TO authenticated;
GRANT SELECT (id, reporter_id, target_user_id, slot_id, reason, detail, status, created_at) ON TABLE public.reports TO authenticated;
GRANT UPDATE (display_name, avatar_url, languages, current_hotel_id, email_notifications, locale) ON TABLE public.users TO authenticated;

-- 4. 함수 실행 (03 4절)
GRANT EXECUTE ON FUNCTION
  public.cancel_venue_request(uuid),
  public.check_in_with_code(uuid,text),
  public.complete_onboarding(text,text,text,text[],boolean,boolean,boolean),
  public.create_slot(text,uuid,text,text,timestamp with time zone,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean),
  public.get_slot_social_links(uuid),
  public.handle_new_user(),
  public.issue_checkin_code(uuid),
  public.join_slot(uuid,boolean,boolean),
  public.leave_slot(uuid),
  public.legal_version(),
  public.remove_social_link(text),
  public.request_venue_slot(text,text,text,text,timestamp with time zone,integer,text),
  public.set_social_sharing(uuid,boolean),
  public.upsert_social_link(text,text,boolean)
TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.accept_legal(boolean,boolean),
  public.am_i_operator(),
  public.list_my_blocks(),
  public.list_my_review_targets(),
  public.request_social_verification(text),
  public.submit_review(uuid,jsonb),
  public.submit_social_verification(uuid)
TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.admin_cancel_slot(uuid,uuid,text,text,uuid),
  public.admin_replace_walk_times(uuid,uuid,jsonb),
  public.admin_resolve_social_verification(uuid,uuid,text,text),
  public.admin_rotate_hotel_code(uuid,uuid),
  public.admin_rotate_venue_qr(uuid,uuid),
  public.admin_save_benefit(uuid,uuid,jsonb,integer,boolean,timestamp with time zone,timestamp with time zone,uuid),
  public.admin_save_curated_venue(uuid,text,text,text,text,text,double precision,double precision,text,boolean,integer,boolean,uuid),
  public.admin_save_hotel(uuid,text,text,text,double precision,double precision,boolean,uuid),
  public.admin_save_venue(uuid,text,text,text,text,text,double precision,double precision,text,integer,boolean,uuid),
  public.admin_set_report_status(uuid,uuid,text,text,text),
  public.admin_set_staff_pin(uuid,uuid,text),
  public.admin_set_user_suspension(uuid,uuid,boolean,text,uuid),
  public.benefit_text_valid(jsonb),
  public.claim_email_notifications(integer),
  public.cron_health(),
  public.delete_account(uuid),
  public.disable_email_notifications(uuid),
  public.email_notification_types(),
  public.finish_email_notification(uuid,boolean),
  public.hit_rate_limit(text,integer,integer),
  public.is_trust_verified(uuid),
  public.late_cancel_penalty(),
  public.legal_consent_outdated(uuid),
  public.log_admin_action(uuid,text,text,text,text,jsonb),
  public.manual_verification_platforms(),
  public.mark_social_verified(uuid,text,text),
  public.new_hotel_code(),
  public.new_verification_code(),
  public.normalize_display_name(text),
  public.notifications_set_email_state(),
  public.oauth_verification_platforms(),
  public.participants_sync_checked_in_count(),
  public.perform_check_in(uuid,uuid),
  public.promote_next_host(uuid),
  public.record_identity_decision(text,text,text),
  public.redeem_benefit(uuid),
  public.refresh_slot_status(uuid),
  public.reminder_lead(),
  public.request_email_dispatch(),
  public.resolve_venue_request(uuid,uuid,text,uuid,timestamp with time zone,timestamp with time zone,integer,text),
  public.review_manner_delta(integer),
  public.review_window(),
  public.set_venue_request_contacting(uuid,uuid),
  public.slot_maintenance(),
  public.slots_guard_fixed_columns(),
  public.start_identity_verification(uuid,text,text),
  public.users_purge_identity_sessions(),
  public.verify_social_oauth(uuid,text,text)
TO service_role;

-- 5. 자동 권한 끄기: 이 뒤에 postgres가 public에 만드는 객체는 세 역할에 아무 권한도 자동으로 주지 않는다
-- (원격 프로젝트와 같은 조건). 함수는 PostgreSQL 기본값대로 PUBLIC 실행 권한이 붙으므로, 지금처럼
-- 마이그레이션에서 REVOKE ... FROM PUBLIC 후 필요한 역할에 GRANT한다.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role;
