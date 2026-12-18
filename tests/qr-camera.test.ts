import { describe, expect, it, vi } from "vitest";

const jsqr = vi.hoisted(() => vi.fn());
vi.mock("jsqr", () => ({ default: jsqr }));

import { cameraProblem, createQrDecoder } from "@/lib/check-in/camera";

const video = { videoWidth: 1440, videoHeight: 1080 } as HTMLVideoElement;

function fakeWindow(detector?: { formats: string[]; values: string[] }) {
  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4), width: w, height: h })),
  };
  const canvas = { width: 0, height: 0, getContext: () => context };
  const win: Record<string, unknown> = { document: { createElement: () => canvas } };
  if (detector) {
    win.BarcodeDetector = class {
      static async getSupportedFormats() {
        return detector.formats;
      }
      async detect() {
        return detector.values.map((rawValue) => ({ rawValue }));
      }
    };
  }
  return { win: win as unknown as Window & typeof globalThis, context, canvas };
}

describe("cameraProblem", () => {
  it("separates a permission refusal from other camera errors", () => {
    expect(cameraProblem(new DOMException("x", "NotAllowedError"))).toBe("denied");
    expect(cameraProblem(new DOMException("x", "SecurityError"))).toBe("denied");
    expect(cameraProblem(new DOMException("x", "NotFoundError"))).toBe("unavailable");
    expect(cameraProblem(new DOMException("x", "NotReadableError"))).toBe("unavailable");
    expect(cameraProblem("weird")).toBe("unavailable");
  });
});

describe("createQrDecoder", () => {
  it("uses BarcodeDetector when it reads QR codes", async () => {
    const { win } = fakeWindow({ formats: ["ean_13", "qr_code"], values: ["v1.abc"] });
    const decode = await createQrDecoder(win);
    expect(await decode(video)).toBe("v1.abc");
    expect(jsqr).not.toHaveBeenCalled();
  });

  it("falls back to jsQR without BarcodeDetector or QR support, scaling big frames down", async () => {
    for (const detector of [undefined, { formats: ["ean_13"], values: [] }]) {
      jsqr.mockReset().mockReturnValue({ data: "v1.jsqr" });
      const { win, canvas } = fakeWindow(detector);
      const decode = await createQrDecoder(win);
      expect(await decode(video)).toBe("v1.jsqr");
      expect([canvas.width, canvas.height]).toEqual([720, 540]);
      expect(jsqr).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 720, 540, expect.any(Object));
    }
  });

  it("returns null when nothing is found or the video has no frame yet", async () => {
    jsqr.mockReset().mockReturnValue(null);
    const decode = await createQrDecoder(fakeWindow().win);
    expect(await decode(video)).toBeNull();
    expect(await decode({ videoWidth: 0, videoHeight: 0 } as HTMLVideoElement)).toBeNull();
  });
});
