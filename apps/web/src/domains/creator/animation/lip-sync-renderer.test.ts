import { afterEach, describe, expect, it, vi } from "vitest";
import { drawLipSyncFrame, loadLipSyncSprites } from "./lip-sync-renderer";
import { correctLipSyncRange, createLipSyncPlan, DEFAULT_LIP_SYNC_PLACEMENT, type LipSyncRaster } from "./lip-sync-model";

const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const image: LipSyncRaster = { dataUrl, width: 1, height: 1 };
const known: LipSyncRaster = { ...image, provenance: { schemaVersion: 1, origin: "ai-generated", provider: "fixture" } };
const audio = { name: "fixture.wav", blob: new Blob(), sampleRate: 24000, channels: [new Float32Array(24000)], durationSec: 1 };
class FixtureImage {
  naturalWidth = 1; naturalHeight = 1; onload: (() => void) | null = null; onerror: (() => void) | null = null;
  set src(_value: string) { queueMicrotask(() => this.onload?.()); }
}
afterEach(() => vi.unstubAllGlobals());

describe("2D 미리보기와 영상이 공유하는 실제 그리기 경계", () => {
  it.each(["known-base", "unknown", "unused-mouth", "used-mouth"] as const)("%s의 실제 사용 이력으로만 표시한다", async kind => {
    // PNG 바이트·이력 검증은 실제 코드, DOM 디코더와 Canvas만 이 단위 테스트에서 명시적으로 주입한다.
    vi.stubGlobal("Image", FixtureImage);
    const sprites = await loadLipSyncSprites(kind === "known-base" ? known : image, { closed: image, open: image, wide: known });
    const initial = createLipSyncPlan(audio); const plan = kind === "used-mouth" ? correctLipSyncRange(initial, 0, 0.5, "E") : initial;
    const fillText = vi.fn(); const drawImage = vi.fn();
    const context = { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), fillRect: vi.fn(), drawImage, translate: vi.fn(), rotate: vi.fn(), measureText: () => ({ width: 100 }), fillText } as unknown as CanvasRenderingContext2D;
    drawLipSyncFrame(context, { width: 320, height: 240 }, sprites, plan, DEFAULT_LIP_SYNC_PLACEMENT, 0);
    expect(drawImage).toHaveBeenCalledTimes(2); expect(sprites.baseProvenance?.sourceSha256).toMatch(/^[a-f0-9]{64}$/u);
    if (kind === "known-base" || kind === "used-mouth") expect(fillText).toHaveBeenCalledWith("AI GENERATED", expect.any(Number), expect.any(Number));
    else expect(fillText).not.toHaveBeenCalled();
    expect(image.dataUrl).toBe(dataUrl); expect(known.dataUrl).toBe(dataUrl);
  });
});
