import { describe, expect, it, vi } from "vitest";

import {
  CUT_POSE_PRESETS,
  CUT_PSD_FOLDERS,
  createCutRgbaBuffer,
  type CutRgbaBuffer,
} from "./cut-production-types";
import {
  buildServerAiSketchPrompt,
  generateLocalCutSketchDraft,
  generateServerAiSketchDraft,
  KOREAN_WEBTOON_HEAD_RATIO,
} from "./cut-sketch-draft-engine";

function bufferHash(buffer: CutRgbaBuffer): string {
  let hash = 2166136261;
  for (let i = 0; i < buffer.data.length; i += 4) {
    hash = Math.imul(hash ^ buffer.data[i]!, 16777619);
    hash = Math.imul(hash ^ buffer.data[i + 1]!, 16777619);
    hash = Math.imul(hash ^ buffer.data[i + 2]!, 16777619);
    hash = Math.imul(hash ^ buffer.data[i + 3]!, 16777619);
  }
  return (hash >>> 0).toString(16);
}

describe("cut-sketch-draft-engine", () => {
  it("6종 포즈 프리셋을 7.5등신 블루라인 스케치로 결정적 생성한다", () => {
    const hashes = new Set<string>();
    for (const pose of CUT_POSE_PRESETS) {
      const first = generateLocalCutSketchDraft({ width: 96, height: 160, pose });
      const second = generateLocalCutSketchDraft({ width: 96, height: 160, pose });
      expect(first.headRatio).toBe(KOREAN_WEBTOON_HEAD_RATIO);
      expect(first.layer.folder).toBe(CUT_PSD_FOLDERS.roughSketch);
      expect(first.layer.source.isServerAi).toBe(false);
      expect(first.bluelinePixelCount).toBeGreaterThan(80);
      expect(first.layer.rgba.data).toEqual(second.layer.rgba.data);

      // 그려진 모든 유색 픽셀이 청색 우위(b - max(r, g) > 28)를 유지해야 한다.
      let nonBlueOpaque = 0;
      const d = first.layer.rgba.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3]! > 20 && d[i + 2]! - Math.max(d[i]!, d[i + 1]!) <= 28) {
          nonBlueOpaque += 1;
        }
      }
      expect(nonBlueOpaque).toBe(0);
      hashes.add(bufferHash(first.layer.rgba));
    }
    expect(hashes.size).toBe(CUT_POSE_PRESETS.length);
  });

  it("투시 가이드와 팔레트 힌트·3D 재촬영 가이드를 블루라인 언더레이로 반영한다", () => {
    const base = generateLocalCutSketchDraft({
      width: 96,
      height: 128,
      pose: "standing-front",
      perspective: { horizonYRatio: 0.35, vanishingXRatio: 0.2, gridDensity: 4 },
    });
    const shifted = generateLocalCutSketchDraft({
      width: 96,
      height: 128,
      pose: "standing-front",
      perspective: { horizonYRatio: 0.78, vanishingXRatio: 0.85, gridDensity: 8 },
    });
    expect(base.perspective.horizonY).not.toBe(shifted.perspective.horizonY);
    expect(bufferHash(base.layer.rgba)).not.toBe(bufferHash(shifted.layer.rgba));

    const warmHint = generateLocalCutSketchDraft({
      width: 96,
      height: 128,
      pose: "standing-front",
      paletteHint: { hair: "#C84B31", primaryOutfit: "#E09F3E" },
    });
    const d = warmHint.layer.rgba.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! > 20) expect(d[i + 2]! - Math.max(d[i]!, d[i + 1]!)).toBeGreaterThan(28);
    }

    const guide = createCutRgbaBuffer(32, 32);
    for (let x = 6; x < 26; x += 1) {
      const idx = (16 * 32 + x) * 4;
      guide.data[idx] = 20;
      guide.data[idx + 1] = 20;
      guide.data[idx + 2] = 20;
      guide.data[idx + 3] = 255;
    }
    const withReshoot = generateLocalCutSketchDraft({
      width: 96,
      height: 128,
      pose: "standing-front",
      reshootGuideRgba: guide,
    });
    const withoutReshoot = generateLocalCutSketchDraft({
      width: 96,
      height: 128,
      pose: "standing-front",
    });
    expect(withReshoot.bluelinePixelCount).toBeGreaterThan(withoutReshoot.bluelinePixelCount);
  });

  it("서버 AI 스케치 어댑터는 성공 시 출처를 남기고 실패 시 로컬 폴백 없이 오류를 반환한다", async () => {
    const prompt = buildServerAiSketchPrompt({ width: 64, height: 64, pose: "walking" }, "비 오는 골목");
    expect(prompt).toContain("보행 동작");
    expect(prompt).toContain("비 오는 골목");

    const decoded = createCutRgbaBuffer(64, 64);
    const client = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        dataUrl: "data:image/png;base64,AAAA",
        width: 64,
        height: 64,
        provider: "cloudflare",
        model: "flux-sketch",
      },
    });
    const okResult = await generateServerAiSketchDraft(
      { width: 64, height: 64, pose: "walking", prompt: "비 오는 골목" },
      {
        client,
        now: () => new Date("2026-12-29T00:00:00.000Z"),
        decodeDataUrl: async () => decoded,
      },
    );
    expect(client).toHaveBeenCalledTimes(1);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.data.layer.source.isServerAi).toBe(true);
      expect(okResult.data.provenance).toMatchObject({
        action: "generated",
        provider: "cloudflare",
        model: "flux-sketch",
        transport: "server",
        createdAt: "2026-12-29T00:00:00.000Z",
      });
    }

    // HTTP 실패 → 명시적 http_error (로컬 스케치 반환 없음)
    const httpFail = await generateServerAiSketchDraft(
      { width: 64, height: 64, pose: "walking", prompt: "테스트" },
      {
        fetchFn: vi.fn().mockResolvedValue(new Response("err", { status: 503 })),
        decodeDataUrl: async () => decoded,
      },
    );
    expect(httpFail).toMatchObject({ ok: false, code: "http_error", status: 503 });

    // 네트워크 오류 → network_error
    const netFail = await generateServerAiSketchDraft(
      { width: 64, height: 64, pose: "walking", prompt: "테스트" },
      {
        fetchFn: vi.fn().mockRejectedValue(new Error("offline")),
        decodeDataUrl: async () => decoded,
      },
    );
    expect(netFail).toMatchObject({ ok: false, code: "network_error", message: "offline" });

    // 빈 프롬프트 → invalid_input
    const emptyFail = await generateServerAiSketchDraft(
      { width: 64, height: 64, pose: "walking", prompt: "   " },
      { client },
    );
    expect(emptyFail).toMatchObject({ ok: false, code: "invalid_input" });

    // 취소 신호 → cancelled
    const controller = new AbortController();
    controller.abort();
    const abortFail = await generateServerAiSketchDraft(
      { width: 64, height: 64, pose: "walking", prompt: "테스트" },
      { signal: controller.signal, client },
    );
    expect(abortFail).toMatchObject({ ok: false, code: "cancelled" });
  });
});
