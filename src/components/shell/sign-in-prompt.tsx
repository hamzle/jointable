"use client";

import * as React from "react";
import { useTranslations } from "next-intl";

import { BottomSheet } from "@/components/ui/bottom-sheet";
import { saveIntent, type Intent } from "@/lib/intent";

/**
 * 로그인이 필요한 동작에서 로그인 시트를 연다. 의도(intent)는 쿠키에 보존한다.
 * 시트 안의 로그인 수단(Google, Apple, 이메일 OTP)은 JT-102에서 채운다.
 */
const SignInPromptContext = React.createContext<{ open: (intent: Intent) => void } | null>(null);

export function useSignInPrompt() {
  const context = React.useContext(SignInPromptContext);
  if (!context) throw new Error("useSignInPrompt must be used inside <SignInPromptProvider>");
  return context;
}

export function SignInPromptProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("signIn");
  const [open, setOpen] = React.useState(false);

  const value = React.useMemo(
    () => ({
      open: (intent: Intent) => {
        saveIntent(intent);
        setOpen(true);
      },
    }),
    [],
  );

  return (
    <SignInPromptContext.Provider value={value}>
      {children}
      <BottomSheet open={open} onOpenChange={setOpen} title={t("title")}>
        {/* JT-102: 로그인 수단 버튼 */}
        <div data-slot="sign-in-options" />
      </BottomSheet>
    </SignInPromptContext.Provider>
  );
}
