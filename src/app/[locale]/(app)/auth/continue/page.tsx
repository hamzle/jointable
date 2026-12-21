import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { AuthContinue } from "@/components/shell/auth-continue";
import type { Locale } from "@/lib/i18n/routing";

// OAuth 복귀 지점(/api/auth/callback → 여기). 의도를 이어서 실행하고 다른 화면으로 옮긴다.
export default async function AuthContinuePage({ params }: PageProps<"/[locale]/auth/continue">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return (
    <main className="px-4 py-8">
      <Suspense>
        <AuthContinue />
      </Suspense>
    </main>
  );
}
