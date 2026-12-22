"use client";

import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { z } from "zod";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { ConsentForm } from "@/components/legal/consent-form";
import { OnboardingForm } from "@/components/onboarding/onboarding-form";
import { SocialLinkForm } from "@/components/onboarding/social-link-form";
import { useToast } from "@/components/ui/toast";
import { authErrorKey, type AuthErrorKey } from "@/lib/auth/errors";
import { usePathname, useRouter } from "@/lib/i18n/navigation";
import { saveIntent, type Intent } from "@/lib/intent";
import { createClient } from "@/lib/supabase/client";
import { useResumeIntent } from "./use-resume-intent";

/**
 * 로그인 시트(04 S1): Google, Apple, 이메일 OTP. 의도(intent)는 열 때 쿠키에 보존하고,
 * 로그인 후 서버 Action(resumeIntentAction)이 다시 검증해 실행한다.
 * 온보딩 단계의 내용은 JT-103에서 채운다.
 */
type Step = "methods" | "email" | "code" | "onboarding" | "social" | "consent";

type SignInPrompt = {
  /** 로그인 시트를 연다. intent를 주면 로그인 후 이어서 실행한다. */
  open: (intent?: Intent) => void;
  /** 로그인은 됐고 온보딩이 필요할 때(OAuth 복귀 등) */
  openOnboarding: () => void;
  /** 바뀐 약관에 다시 동의해야 할 때(TERMS_UPDATED). 마치면 보존한 의도를 이어서 실행한다 */
  openConsent: () => void;
};

const SignInPromptContext = React.createContext<SignInPrompt | null>(null);

export function useSignInPrompt() {
  const context = React.useContext(SignInPromptContext);
  if (!context) throw new Error("useSignInPrompt must be used inside <SignInPromptProvider>");
  return context;
}

const emailSchema = z.email();
const codeSchema = z.string().regex(/^\d{6,10}$/);

const FIELD_CLASS =
  "h-12 w-full rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive";

/** 로그인 후 다른 화면으로 옮겨 가면(주소가 바뀌면) 시트를 닫는다 */
function LeaveWatcher({ from, onLeft }: { from: string; onLeft: () => void }) {
  const pathname = usePathname();
  React.useEffect(() => {
    if (pathname !== from) onLeft();
  }, [pathname, from, onLeft]);
  return null;
}

export function SignInPromptProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("signIn");
  const tSocial = useTranslations("social");
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<Step>("methods");
  // 로그인 후 다른 화면으로 옮길 때는 주소가 바뀐 뒤에 시트를 닫는다.
  // 먼저 닫으면 시트가 넣어 둔 기록을 history.back()으로 지우면서 이동이 취소된다.
  const [closeWhenLeaving, setCloseWhenLeaving] = React.useState<string | null>(null);
  const onLeft = React.useCallback(() => {
    setCloseWhenLeaving(null);
    setOpen(false);
  }, []);

  const value = React.useMemo<SignInPrompt>(
    () => ({
      open: (intent) => {
        if (intent) saveIntent(intent);
        setStep("methods");
        setOpen(true);
      },
      openOnboarding: () => {
        setStep("onboarding");
        setOpen(true);
      },
      openConsent: () => {
        setStep("consent");
        setOpen(true);
      },
    }),
    [],
  );

  const titles: Record<Step, string> = {
    methods: t("title"),
    email: t("emailTitle"),
    code: t("codeTitle"),
    onboarding: t("onboardingTitle"),
    social: tSocial("title"),
    consent: t("consentTitle"),
  };

  return (
    <SignInPromptContext.Provider value={value}>
      {children}
      {closeWhenLeaving !== null ? (
        // usePathname()은 Suspense 안에서만 읽는다(동적 경로의 정적 셸 생성을 막지 않도록)
        <React.Suspense fallback={null}>
          <LeaveWatcher from={closeWhenLeaving} onLeft={onLeft} />
        </React.Suspense>
      ) : null}
      <BottomSheet open={open} onOpenChange={setOpen} title={titles[step]}>
        {open && (
          <SignInFlow
            step={step}
            onStep={setStep}
            onDone={() => setOpen(false)}
            onNavigated={() => setCloseWhenLeaving(window.location.pathname)}
          />
        )}
      </BottomSheet>
    </SignInPromptContext.Provider>
  );
}

function SignInFlow({
  step,
  onStep,
  onDone,
  onNavigated,
}: {
  step: Step;
  onStep: (step: Step) => void;
  onDone: () => void;
  onNavigated: () => void;
}) {
  const t = useTranslations("signIn");
  const tErrors = useTranslations("errors");
  const toast = useToast();
  const router = useRouter();
  const resume = useResumeIntent();
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const errorId = React.useId();

  const errorText = (key: AuthErrorKey) =>
    key === "rateLimited" ? tErrors("rpc.RATE_LIMITED") : t(`errors.${key}`);

  async function startOAuth(provider: "google" | "apple") {
    const { error: oauthError } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/api/auth/callback` },
    });
    // 성공하면 제공자 화면으로 이동한다
    if (oauthError) toast.show({ tone: "error", message: errorText(authErrorKey(oauthError)) });
  }

  async function sendCode(isResend = false) {
    const parsed = emailSchema.safeParse(email.trim());
    if (!parsed.success) {
      setError(t("errors.invalidEmail"));
      return;
    }
    const { error: otpError } = await createClient().auth.signInWithOtp({
      email: parsed.data,
      options: { shouldCreateUser: true },
    });
    if (otpError) {
      setError(errorText(authErrorKey(otpError)));
      return;
    }
    setError(null);
    setCode("");
    if (isResend) toast.show({ message: t("resent") });
    onStep("code");
  }

  async function verifyCode() {
    const token = code.trim();
    if (!codeSchema.safeParse(token).success) {
      setError(t("errors.invalidCode"));
      return;
    }
    const { error: verifyError } = await createClient().auth.verifyOtp({
      email: email.trim(),
      token,
      type: "email",
    });
    if (verifyError) {
      setError(errorText(authErrorKey(verifyError)));
      return;
    }
    setError(null);
    await continueIntent();
  }

  /** 로그인·온보딩을 마친 뒤 보존한 의도를 실행한다 */
  async function continueIntent() {
    const next = await resume();
    if (next === "onboarding") onStep("onboarding");
    else if (next === "consent") onStep("consent");
    else if (next === "navigated") onNavigated();
    else onDone();
  }

  const errorMessage = error ? (
    <p id={errorId} role="alert" className="text-caption text-destructive">
      {error}
    </p>
  ) : null;

  if (step === "methods") {
    return (
      <div data-slot="sign-in-options" className="flex flex-col gap-3">
        <Button variant="secondary" onClick={() => startOAuth("google")}>
          {t("google")}
        </Button>
        <Button variant="secondary" onClick={() => startOAuth("apple")}>
          {t("apple")}
        </Button>
        <Button
          variant="secondary"
          offlineSafe
          onClick={() => {
            setError(null);
            onStep("email");
          }}
        >
          <Mail {...ICON_PROPS} />
          {t("email")}
        </Button>
      </div>
    );
  }

  if (step === "email") {
    return (
      <form className="flex flex-col gap-3" noValidate onSubmit={(event) => event.preventDefault()}>
        <label className="flex flex-col gap-1.5 text-label text-ink">
          {t("emailLabel")}
          <input
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={FIELD_CLASS}
          />
        </label>
        {errorMessage}
        <Button type="submit" onClick={() => sendCode()}>
          {t("sendCode")}
        </Button>
      </form>
    );
  }

  if (step === "code") {
    return (
      <form className="flex flex-col gap-3" noValidate onSubmit={(event) => event.preventDefault()}>
        <p className="text-body text-muted-foreground">{t("codeSent", { email: email.trim() })}</p>
        <label className="flex flex-col gap-1.5 text-label text-ink">
          {t("codeLabel")}
          <input
            type="text"
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={10}
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={`${FIELD_CLASS} tracking-widest`}
          />
        </label>
        {errorMessage}
        <Button type="submit" onClick={verifyCode}>
          {t("verify")}
        </Button>
        <div className="flex flex-wrap justify-between">
          <Button type="button" variant="quiet" size="sm" onClick={() => sendCode(true)}>
            {t("resend")}
          </Button>
          <Button
            type="button"
            variant="quiet"
            size="sm"
            offlineSafe
            onClick={() => {
              setError(null);
              onStep("email");
            }}
          >
            {t("changeEmail")}
          </Button>
        </div>
      </form>
    );
  }

  if (step === "onboarding") {
    // 1단계를 이번에 마쳤으면 2단계(SNS, 선택)로, 이미 온보딩한 사용자면 바로 의도를 실행한다
    return (
      <OnboardingForm
        onComplete={(result) => (result === "completed" ? onStep("social") : continueIntent())}
      />
    );
  }

  if (step === "consent") {
    // 다시 동의한 뒤: 서버 화면(진입 판단)을 새로 읽고, 보존한 의도가 있으면 이어서 실행한다(결과 문구는 그 흐름이 보인다)
    return (
      <ConsentForm
        onDone={async () => {
          router.refresh();
          await continueIntent();
        }}
      />
    );
  }

  // 2단계: 계정을 추가하든 건너뛰든 보존한 의도를 이어서 실행한다
  return <SocialLinkForm onDone={continueIntent} />;
}
