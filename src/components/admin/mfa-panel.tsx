"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { verifyMfaAction } from "@/lib/admin/actions";
import { useRouter } from "@/lib/i18n/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * 운영자 2단계 인증(JT-801, TOTP). 등록된 인증 앱이 없으면 등록(QR·설정 키)부터 하고,
 * 있으면 코드만 받는다. 코드 검증은 서버(verifyMfaAction)가 시도 횟수를 세며 하고,
 * 성공하면 세션이 aal2가 되고 감사 로그가 남는다. 그 뒤 운영자 화면으로 간다.
 */
type Phase =
  | { kind: "loading" }
  | { kind: "load_error" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "verify"; factorId: string };

type CodeError = "invalidCode" | "rateLimited" | "loadError" | "forbidden" | null;

const ERROR_FOR = { INVALID_CODE: "invalidCode", RATE_LIMITED: "rateLimited", FORBIDDEN: "forbidden", SYSTEM: "loadError" } as const;

const CODE_LENGTH = 6;

export function MfaPanel() {
  const t = useTranslations("admin.mfa");
  const tAdmin = useTranslations("admin");
  const router = useRouter();
  const [phase, setPhase] = React.useState<Phase>({ kind: "loading" });
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<CodeError>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const errorId = React.useId();

  const start = React.useCallback(async () => {
    setPhase({ kind: "loading" });
    const { auth } = createClient();
    const factors = await auth.mfa.listFactors();
    if (factors.error) return setPhase({ kind: "load_error" });
    const verified = factors.data.totp[0];
    if (verified) return setPhase({ kind: "verify", factorId: verified.id });

    // 등록을 끝내지 못한 인증 앱(unverified)은 지우고 새로 등록한다
    for (const factor of factors.data.all) {
      if (factor.factor_type === "totp" && factor.status === "unverified") {
        await auth.mfa.unenroll({ factorId: factor.id });
      }
    }
    const enrolled = await auth.mfa.enroll({ factorType: "totp" });
    if (enrolled.error) return setPhase({ kind: "load_error" });
    setPhase({ kind: "enroll", factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
  }, []);

  React.useEffect(() => {
    // 화면에 들어오면 인증 상태(Supabase Auth, 외부 시스템)를 읽어 온다
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 외부 시스템과 동기화
    void start();
  }, [start]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (phase.kind !== "enroll" && phase.kind !== "verify") return;
    if (code.length !== CODE_LENGTH) return setError("invalidCode");
    setSubmitting(true);
    setError(null);
    const result = await verifyMfaAction({ factorId: phase.factorId, code });
    if (!result.ok) {
      setSubmitting(false);
      setCode("");
      return setError(ERROR_FOR[result.code]);
    }
    router.replace("/admin");
    router.refresh();
  };

  if (phase.kind === "loading") {
    return <div className="h-64 w-full max-w-sm rounded-card bg-surface-sunken" aria-hidden />;
  }
  if (phase.kind === "load_error") {
    return (
      <div className="flex flex-col items-start gap-4" role="alert">
        <p className="text-body text-ink">{t("loadError")}</p>
        <Button variant="secondary" onClick={() => void start()}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  return (
    <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={(event) => void submit(event)} data-phase={phase.kind}>
      {phase.kind === "enroll" ? (
        <>
          <p className="text-body text-ink">{t("enrollIntro")}</p>
          {/* Supabase가 만든 SVG 데이터 주소. 외부로 나가지 않는다 */}
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL이라 이미지 최적화가 필요 없다 */}
          <img src={phase.qr} alt={t("qrAlt")} width={192} height={192} className="size-48 rounded-input border border-border bg-surface p-2" />
          <div className="flex flex-col gap-1">
            <span className="text-label text-muted-foreground">{t("secretLabel")}</span>
            <code className="break-all rounded-input bg-surface-sunken px-3 py-2 text-body-sm text-ink" data-testid="mfa-secret">
              {phase.secret}
            </code>
          </div>
        </>
      ) : (
        <p className="text-body text-ink">{t("verifyIntro")}</p>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("codeLabel")}</span>
        <input
          name="code"
          className="h-12 rounded-input border border-border-strong bg-surface px-3 text-body tabular-nums text-ink"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={CODE_LENGTH}
          value={code}
          disabled={submitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
            if (error) setError(null);
          }}
          data-testid="mfa-code"
        />
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error === "forbidden" ? tAdmin("errors.FORBIDDEN") : t(error)}
        </p>
      ) : null}
      <Button type="submit" pending={submitting}>
        {phase.kind === "enroll" ? t("submitEnroll") : t("submitVerify")}
      </Button>
    </form>
  );
}
