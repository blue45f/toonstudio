import { describe, expect, it, vi } from "vitest";

import { createCutRgbaBuffer } from "./cut-production-types";
import { extractLocalCutLineart, generateServerAiCleanLineart } from "./cut-lineart-extractor";
import { generateLocalCutSketchDraft } from "./cut-sketch-draft-engine";

function paintRect(
  buffer: ReturnType<typeof createCutRgbaBuffer>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const idx = (y * buffer.width + x) * 4;
      buffer.data[idx] = r;
      buffer.data[idx + 1] = g;
      buffer.data[idx + 2] = b;
      buffer.data[idx + 3] = a;
    }
  }
}

describe("cut-lineart-extractor", () => {
  it("로컬 블루라인 스케치를 임계치 기반으로 억제해 클린 투명 선화로 정리한다", () => {
    const sketch = generateLocalCutSketchDraft({ width: 80, height: 120, pose: "standing-front" });
    const result = extractLocalCutLineart(sketch.layer.rgba);
    expect(result.suppressedBluePixelCount).toBeGreaterThan(80);
    expect(result.inkPixelCount).toBe(0);
    expect(result.layer.source.isServerAi).toBe(false);
  });

  it("청색 스케치 위 먹선만 #1E1C24 투명 선화로 추출한다", () => {
    const src = createCutRgbaBuffer(64, 64);
    // 블루 스케치 획(#3B82C4: b - max(r, g) = 66 > 28)
    paintRect(src, 8, 8, 56, 10, 59, 130, 196, 255);
    // 먹선 획(#1E1C24)
    paintRect(src, 20, 20, 44, 21, 30, 28, 36, 255);
    // 약한 회색 보조선(detail 테스트용)
    paintRect(src, 20, 40, 44, 40, 238, 238, 240, 255);

    const standard = extractLocalCutLineart(src, { lineWidth: 1.4, detail: 0.15, taper: 0 });
    expect(standard.suppressedBluePixelCount).toBeGreaterThan(100);
    expect(standard.inkPixelCount).toBeGreaterThan(40);
    // 블루 픽셀 위치(y=9, x=24)는 투명해야 함
    expect(standard.layer.rgba.data[(9 * 64 + 24) * 4 + 3]).toBe(0);
    // 먹선 픽셀 위치(y=20, x=32)는 #1E1C24 불투명 잉크여야 함
    const inkIdx = (20 * 64 + 32) * 4;
    expect(standard.layer.rgba.data[inkIdx]).toBe(0x1e);
    expect(standard.layer.rgba.data[inkIdx + 1]).toBe(0x1c);
    expect(standard.layer.rgba.data[inkIdx + 2]).toBe(0x24);
    expect(standard.layer.rgba.data[inkIdx + 3]).toBeGreaterThan(180);

    // detail 상승 시 약한 선까지 포착
    const highDetail = extractLocalCutLineart(src, { lineWidth: 1.4, detail: 0.95, taper: 0 });
    expect(highDetail.inkPixelCount).toBeGreaterThan(standard.inkPixelCount);

    // lineWidth 확대 시 픽셀 수 증가
    const thick = extractLocalCutLineart(src, { lineWidth: 3.0, detail: 0.35, taper: 0 });
    expect(thick.inkPixelCount).toBeGreaterThan(standard.inkPixelCount);

    // taper 적용 시 선 끝점 알파가 줄어들어야 함
    const flatTip = extractLocalCutLineart(src, { lineWidth: 1.0, detail: 0.4, taper: 0 });
    const taperedTip = extractLocalCutLineart(src, { lineWidth: 1.0, detail: 0.4, taper: 1 });
    const tipIdx = (20 * 64 + 20) * 4 + 3;
    expect(taperedTip.layer.rgba.data[tipIdx]!).toBeLessThan(flatTip.layer.rgba.data[tipIdx]!);
  });

  it("서버 AI 선화 어댑터는 참조 버퍼를 전달하고 실패 시 숨은 폴백 없이 오류를 반환한다", async () => {
    const sketch = createCutRgbaBuffer(32, 32);
    paintRect(sketch, 4, 4, 28, 5, 59, 130, 196, 255);
    const failClient = vi.fn().mockResolvedValue({
      ok: false,
      code: "http_error",
      status: 429,
      message: "한도 초과",
    });
    const failed = await generateServerAiCleanLineart(
      { sketchRgba: sketch, prompt: "깔끔한 펜선" },
      { client: failClient },
    );
    expect(failClient).toHaveBeenCalledTimes(1);
    expect(failClient.mock.calls[0]?.[0]?.referenceRgba).toBe(sketch);
    expect(failed).toMatchObject({ ok: false, code: "http_error", status: 429 });
  });
});
