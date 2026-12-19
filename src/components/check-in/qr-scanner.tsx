"use client";

import { CameraOff, CircleCheck, ScanLine } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  cameraProblem,
  canUseCamera,
  createQrDecoder,
  openRearCamera,
  stopStream,
  type QrDecoder,
} from "@/lib/check-in/camera";
import {
  QR_APP_CODES,
  qrCheckInResponse,
  type QrAppCode,
  type QrFailureCode,
} from "@/lib/check-in/qr-response";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { isActionCode, isOperatorCode, type MessageCode, type RpcErrorCode } from "@/lib/rpc/codes";

type Phase =
  | { kind: "starting" }
  | { kind: "scanning" }
  | { kind: "denied" }
  | { kind: "unavailable" }
  | { kind: "submitting" }
  | { kind: "failed"; code: QrFailureCode }
  | { kind: "done"; already: boolean };

/** 프레임을 읽는 간격(ms). 매 프레임 읽지 않아 배터리와 CPU를 아낀다 */
const SCAN_INTERVAL_MS = 200;
const APP_CODES: ReadonlySet<string> = new Set(QR_APP_CODES);

/**
 * 테이블 QR 스캔(venue_qr, 04 S5, JT-403). 화면이 열리면 후면 카메라를 켜고, QR을 읽으면 카메라를 끈 뒤
 * 서버(POST /api/slots/{id}/check-in/qr)로 보낸다. 서명·장소·시간 확인과 체크인은 모두 서버가 한다.
 * 실패하면 문구와 "Scan again"(다시 켜기). 권한 거부면 설정 안내와 "Try again".
 */
export function QrScanner({ slotId, venue, group }: { slotId: string; venue: string; group: string }) {
  const t = useTranslations("checkIn");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const [phase, setPhase] = React.useState<Phase>({ kind: "starting" });
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const decoderRef = React.useRef<QrDecoder | null>(null);
  // 시작할 때마다 늘린다. 이전 시작의 비동기 작업(카메라 열기, 프레임 읽기)이 늦게 끝나도 무시한다.
  const runRef = React.useRef(0);

  const stop = React.useCallback(() => {
    runRef.current += 1;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const submit = React.useCallback(
    async (payload: string) => {
      setPhase({ kind: "submitting" });
      try {
        const response = await fetch(`/api/slots/${slotId}/check-in/qr`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ payload }),
        });
        const parsed = qrCheckInResponse.safeParse(await response.json());
        if (!parsed.success) return setPhase({ kind: "failed", code: "DEFAULT" });
        const body = parsed.data;
        setPhase(body.ok ? { kind: "done", already: body.already } : { kind: "failed", code: body.code });
        // 성공하면 화면을 다시 조회해 성공 화면(인원·혜택 카드, JT-406)으로 바꾼다
        if (body.ok) router.refresh();
      } catch {
        setPhase({ kind: "failed", code: "DEFAULT" });
      }
    },
    [slotId, router],
  );

  const start = React.useCallback(async () => {
    stop();
    const run = runRef.current;
    setPhase({ kind: "starting" });
    if (!canUseCamera()) return setPhase({ kind: "unavailable" });

    let stream: MediaStream;
    try {
      stream = await openRearCamera();
    } catch (error) {
      if (run === runRef.current) setPhase({ kind: cameraProblem(error) });
      return;
    }
    const video = videoRef.current;
    if (run !== runRef.current || !video) return stopStream(stream);
    streamRef.current = stream;
    video.srcObject = stream;
    try {
      await video.play();
      decoderRef.current ??= await createQrDecoder();
    } catch {
      if (run === runRef.current) {
        stop();
        setPhase({ kind: "unavailable" });
      }
      return;
    }
    if (run !== runRef.current) return;
    setPhase({ kind: "scanning" });

    const decode = decoderRef.current;
    const tick = async () => {
      if (run !== runRef.current) return;
      const text = await decode(video).catch(() => null);
      if (run !== runRef.current) return;
      if (text?.trim()) {
        stop();
        void submit(text.trim());
        return;
      }
      setTimeout(tick, SCAN_INTERVAL_MS);
    };
    void tick();
  }, [stop, submit]);

  React.useEffect(() => {
    // 화면에 들어오면 바로 카메라를 켠다(사용자는 체크인 버튼을 눌러 들어왔다).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 카메라(외부 시스템)와 동기화
    void start();
    return stop;
  }, [start, stop]);

  const failureMessage = (code: QrFailureCode) => {
    if (APP_CODES.has(code)) return t(`scan.errors.${code as QrAppCode}`, { venue, group });
    // 대화상자·운영자 전용 코드는 이 화면에서 나오지 않지만, 나오면 기본 문구
    if (code === "DEFAULT" || isActionCode(code as RpcErrorCode) || isOperatorCode(code as RpcErrorCode)) {
      return tErrors("rpc.DEFAULT");
    }
    return tErrors(`rpc.${code as MessageCode}`);
  };

  const cameraOn = phase.kind === "starting" || phase.kind === "scanning";

  return (
    <div className="flex flex-col gap-4" data-phase={phase.kind}>
      <div
        className={
          cameraOn ? "relative aspect-square w-full overflow-hidden rounded-card bg-ink" : "hidden"
        }
      >
        <video
          ref={videoRef}
          className="size-full object-cover"
          muted
          playsInline
          aria-label={t("scan.videoLabel")}
        />
      </div>

      {cameraOn ? (
        <p className="text-center text-body-sm text-muted-foreground" role="status">
          {phase.kind === "starting" ? t("scan.starting") : t("scan.hint", { venue })}
        </p>
      ) : null}

      {phase.kind === "submitting" ? (
        <EmptyState icon={ScanLine} title={<span role="status">{t("scan.checking")}</span>} />
      ) : null}

      {phase.kind === "denied" ? (
        <EmptyState
          icon={CameraOff}
          title={t("scan.deniedTitle")}
          description={t("scan.deniedBody")}
          action={<Button onClick={() => void start()}>{t("scan.tryAgain")}</Button>}
        />
      ) : null}

      {phase.kind === "unavailable" ? (
        <EmptyState
          icon={CameraOff}
          title={t("scan.unavailableTitle")}
          description={t("scan.unavailableBody")}
          action={<Button onClick={() => void start()}>{t("scan.tryAgain")}</Button>}
        />
      ) : null}

      {phase.kind === "failed" ? (
        <EmptyState
          icon={ScanLine}
          title={
            <span role="alert">
              {failureMessage(phase.code)}
            </span>
          }
          action={<Button onClick={() => void start()}>{t("scan.scanAgain")}</Button>}
        />
      ) : null}

      {phase.kind === "done" ? (
        <EmptyState
          icon={CircleCheck}
          title={<span role="status">{t("done.title")}</span>}
          description={phase.already ? t("done.already") : null}
          action={
            <Button asChild variant="secondary">
              <Link href="/my">{t("back")}</Link>
            </Button>
          }
        />
      ) : null}
    </div>
  );
}
