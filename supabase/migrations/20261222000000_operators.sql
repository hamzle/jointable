-- JT-801: 운영자 역할과 감사 로그 (06-backlog D-3 → DB 표 operators, 단일 역할, TOTP 2단계 인증 필수)
-- 운영자 판별·감사 기록은 앱 서버가 한다. 클라이언트는 두 표를 읽지도 쓰지도 못한다(기본 거부).
-- 운영자 부여·회수는 SQL로만 한다(docs/09-operators.md). 앱에는 부여 화면이 없다.

CREATE TABLE operators (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,  -- 부여한 운영자(첫 운영자는 NULL)
  note       TEXT CHECK (note IS NULL OR char_length(note) <= 200),  -- 부여 사유(개인정보를 넣지 않는다)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ  -- 회수 시각. 행을 지우지 않아 감사 로그의 운영자 id가 남는다
);

ALTER TABLE operators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON operators FROM PUBLIC, anon, authenticated;

-- 감사 로그: 누가(operator_id), 언제(created_at), 무엇을(action, target). 추가만 한다.
CREATE TABLE admin_audit_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 외래 키를 두지 않는다: 계정이 지워져도 기록은 남아야 한다(운영자 여부는 log_admin_action이 확인한다)
  operator_id UUID NOT NULL,
  action      TEXT NOT NULL CHECK (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' AND char_length(action) <= 60),
  target_type TEXT CHECK (target_type IS NULL OR target_type ~ '^[a-z][a-z_]*$' AND char_length(target_type) <= 40),
  target_id   TEXT CHECK (target_id IS NULL OR char_length(target_id) BETWEEN 1 AND 100),
  result      TEXT NOT NULL CHECK (result ~ '^(ok|[A-Z][A-Z_]*)$' AND char_length(result) <= 60),  -- ok 또는 RPC 오류 코드
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 4096),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX admin_audit_log_created_at_idx ON admin_audit_log (created_at DESC);
CREATE INDEX admin_audit_log_operator_idx ON admin_audit_log (operator_id, created_at DESC);

ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON admin_audit_log FROM PUBLIC, anon, authenticated;
-- service role도 읽기만 한다. 쓰기는 log_admin_action으로만, 고치거나 지울 수 없다.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON admin_audit_log FROM service_role;
GRANT SELECT ON admin_audit_log TO service_role;
-- operators는 service role이 읽고 쓸 수 있다(Supabase 기본 권한). 앱 코드는 부여·회수하지 않는다(테스트 픽스처만 쓴다)

-- 로그인 사용자가 자기 자신이 운영자인지만 알 수 있다(proxy가 /admin 접근을 가를 때 쓴다).
-- 다른 사람의 운영자 여부는 알 수 없다.
CREATE OR REPLACE FUNCTION am_i_operator() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM operators WHERE user_id = auth.uid() AND revoked_at IS NULL);
$$;

REVOKE ALL ON FUNCTION am_i_operator() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION am_i_operator() TO authenticated, service_role;

-- 운영자 행동 한 건을 기록한다. 앱 서버(service role)가 운영자 권한·2단계 인증을 확인한 뒤 부른다.
-- 반환: { ok: true, id } / { ok: false, code: 'NOT_OPERATOR' | 'INVALID_INPUT' }
CREATE OR REPLACE FUNCTION log_admin_action(
  p_operator UUID, p_action TEXT, p_result TEXT,
  p_target_type TEXT DEFAULT NULL, p_target_id TEXT DEFAULT NULL, p_detail JSONB DEFAULT '{}'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id BIGINT;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;

  BEGIN
    INSERT INTO admin_audit_log (operator_id, action, target_type, target_id, result, detail)
    VALUES (p_operator, p_action, p_target_type, p_target_id, p_result, COALESCE(p_detail, '{}'::jsonb))
    RETURNING id INTO v_id;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

REVOKE ALL ON FUNCTION log_admin_action(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION log_admin_action(UUID, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
