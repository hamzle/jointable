// 카메라·QR 디코딩 도우미(브라우저 전용, 서버 비밀 없음).
// - BarcodeDetector(Android Chrome 등)가 QR을 지원하면 그것을, 없으면 jsQR(iOS Safari 등)을 쓴다.
// - jsQR은 이 함수가 처음 필요할 때만 불러온다(스캔 화면 밖 번들에 들어가지 않게).

export type CameraProblem = "denied" | "unavailable";

/** getUserMedia 오류를 화면 상태로 나눈다. 권한 거부만 "denied", 나머지(장치 없음, http, 사용 중)는 "unavailable" */
export function cameraProblem(error: unknown): CameraProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable";
}

export function canUseCamera(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

export async function openRearCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

type DetectedBarcode = { rawValue: string };
type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
};

/** 비디오 한 프레임에서 QR 문자열을 찾는다. 없으면 null */
export type QrDecoder = (video: HTMLVideoElement) => Promise<string | null>;

/** jsQR 입력 크기 상한(긴 변). 큰 프레임을 줄여 디코딩 시간을 아낀다 */
const MAX_FRAME = 720;

export async function createQrDecoder(win: Window & typeof globalThis = window): Promise<QrDecoder> {
  const Detector = (win as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Detector) {
    const formats = await Detector.getSupportedFormats().catch(() => [] as string[]);
    if (formats.includes("qr_code")) {
      const detector = new Detector({ formats: ["qr_code"] });
      return async (video) => {
        const codes = await detector.detect(video).catch(() => [] as DetectedBarcode[]);
        return codes.find((code) => code.rawValue)?.rawValue ?? null;
      };
    }
  }

  const { default: jsQR } = await import("jsqr");
  const canvas = win.document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    const { videoWidth: w, videoHeight: h } = video;
    if (!context || !w || !h) return null;
    const scale = Math.min(1, MAX_FRAME / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "attemptBoth" })?.data || null;
  };
}
