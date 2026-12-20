"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { checkInWithCodeAction } from "@/lib/check-in/actions";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

const LENGTH = 6;

type Phase =
  | { kind: "entering"; error: string | null }
  | { kind: "submitting" }
  | { kind: "done"; already: boolean; checkedInCount: number | null };

/**
 * 체크인 코드 입력(host_code, 04 S5, JT-405). 입력란 하나를 6칸 모양으로 그린다(붙여넣기·문자 자동 채우기가 그대로 동작).
 * 6자리가 차면 바로 보낸다. rate limit과 코드 확인은 서버가 한다.
 * 체크인 인원이 min 미만이면 방문 인증 안내(BR-22)를 함께 보여 준다.
 */
export function CodeEntry({ slotId, min }: { slotId: string; min: number }) {
  const t = useTranslations("checkIn");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const [code, setCode] = React.useState("");
  const [phase, setPhase] = React.useState<Phase>({ kind: "entering", error: null });
  const [focused, setFocused] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const sending = React.useRef(false);
  const errorId = React.useId();

  const submit = async (value: string) => {
    if (sending.current || value.length !== LENGTH) return;
    sending.current = true;
    setPhase({ kind: "submitting" });
    try {
      const result = await checkInWithCodeAction(slotId, value);
      if (result.kind === "checkedIn") {
        setPhase({ kind: "done", already: result.already, checkedInCount: result.checkedInCount });
        // 화면을 다시 조회해 성공 화면(인원·혜택 카드, JT-406)으로 바꾼다
        router.refresh();
        return;
      }
      setCode("");
      setPhase({ kind: "entering", error: tErrors(`rpc.${result.message.key}`, result.message.values) });
    } catch {
      setCode("");
      setPhase({ kind: "entering", error: tErrors("rpc.DEFAULT") });
    } finally {
      sending.current = false;
    }
  };

  // 오류 뒤에는 다시 입력할 수 있게 입력란으로 돌아간다
  React.useEffect(() => {
    if (phase.kind === "entering" && phase.error) inputRef.current?.focus();
  }, [phase]);

  if (phase.kind === "done") {
    const pending = phase.checkedInCount !== null && phase.checkedInCount < min;
    return (
      <EmptyState
        icon={CircleCheck}
        title={<span role="status">{t("done.title")}</span>}
        description={
          phase.already ? t("done.already") : pending ? <span data-testid="visit-pending">{t("code.visitPending", { n: min })}</span> : null
        }
        action={
          <Button asChild variant="secondary">
            <Link href="/my">{t("back")}</Link>
          </Button>
        }
      />
    );
  }

  const submitting = phase.kind === "submitting";
  const error = phase.kind === "entering" ? phase.error : null;
  const active = Math.min(code.length, LENGTH - 1);

  return (
    <form
      className="flex flex-col gap-4 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(code);
      }}
    >
      <label htmlFor="checkin-code" className="text-body text-ink">
        {t("code.label")}
      </label>
      <div className="relative">
        <div className="grid grid-cols-6 gap-2" aria-hidden>
          {Array.from({ length: LENGTH }, (_, i) => (
            <div
              key={i}
              className={cn(
                "flex h-14 items-center justify-center rounded-input border bg-surface text-time tabular-nums text-ink",
                focused && i === active && !submitting ? "border-primary" : "border-border-strong",
                error ? "border-danger-600" : null,
              )}
            >
              {code[i] ?? ""}
            </div>
          ))}
        </div>
        <input
          ref={inputRef}
          id="checkin-code"
          name="code"
          className="absolute inset-0 size-full cursor-text bg-transparent text-transparent caret-transparent outline-none"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={LENGTH}
          autoFocus
          value={code}
          disabled={submitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, LENGTH);
            setCode(digits);
            if (phase.kind === "entering" && phase.error) setPhase({ kind: "entering", error: null });
            if (digits.length === LENGTH) void submit(digits);
          }}
          data-testid="checkin-code"
        />
      </div>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={submitting || code.length !== LENGTH}>
        {submitting ? t("code.checking") : t("code.submit")}
      </Button>
    </form>
  );
}
