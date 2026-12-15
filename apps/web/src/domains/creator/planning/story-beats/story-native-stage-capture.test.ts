import { describe, expect, it, vi } from "vitest";
import { decodePng } from "image-js";
import { captureStoryNativeStage, createStoryNativeStageActor, parseStoryNativeStageCapture, storyNativeStagePngBytes } from "./story-native-stage-capture";
import { storyNativeStageTestInput, storyNativeStageTestPng, storyNativeStageTestSnapshot } from "./story-native-stage-test-fixture";

vi.mock("@/shared/lib/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n")>();
  const { default: ko } = await import("../../../../../public/i18n/app/storyNativeStage/ko.json");
  return { ...actual, translateNow: (...args: Parameters<typeof actual.translateNow>) => {
    const value: unknown = Reflect.get(ko, args[0]);
    return typeof value === "string" ? value : actual.translateNow(...args);
  } };
});

describe("실제 PNG와 정본 캐릭터를 보관하는 3D 캡처 계약", () => {
  it("네이티브 포저 fragment를 분리하면서 PNG 바이트와 정본 포즈를 보존한다", () => {
    const input = storyNativeStageTestInput(), original = input.actors[0];
    const actor = createStoryNativeStageActor(original.elementId, original.label, {
      pngDataUrl: `${original.preview.dataUrl}#legacy-preview-metadata`, width: 4, height: 3, scene: original.scene,
    });
    expect(actor.preview.dataUrl).toBe(original.preview.dataUrl);
    expect(actor.scene).toEqual(original.scene);
    expect(Array.from(decodePng(storyNativeStagePngBytes(actor.preview)).getRawImage().data)).toEqual(Array.from(decodePng(storyNativeStagePngBytes(original.preview)).getRawImage().data));
  });

  it("실제 인코딩한 전체 PNG 치수와 두 원본 배치를 축소 없이 왕복한다", () => {
    const input = storyNativeStageTestInput(), before = JSON.stringify(input);
    const snapshot = captureStoryNativeStage(input);
    const restored = parseStoryNativeStageCapture(JSON.stringify(snapshot.record), input.scope, snapshot.reference);
    expect(restored).toEqual(snapshot);
    const png = decodePng(storyNativeStagePngBytes(restored.record.composite));
    expect([png.width, png.height]).toEqual([4, 3]);
    expect(restored.record.composite.dataUrl).toBe(input.result.compositePngDataUrl);
    expect(restored.record.placements.map(({ transform }) => transform.position[1])).toEqual([0.47, 0.55]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("이름만 다른 같은 모델과 오래된 런타임 영수증을 거절한다", () => {
    const input = storyNativeStageTestInput();
    const second = { ...input.actors[0], elementId: input.actors[1].elementId, label: "이름만 바꿈",
      scene: { ...input.actors[0].scene, model: { ...input.actors[0].scene.model, name: "다른 이름" } } };
    expect(() => captureStoryNativeStage({ ...input, actors: [input.actors[0], second] })).toThrow(/서로 다른/u);
    const capture = input.result.linkedCharacterCapture;
    if (!capture) throw new Error("영수증 fixture 누락");
    expect(() => captureStoryNativeStage({ ...input, result: { ...input.result, linkedCharacterCapture: {
      ...capture, stagePlacements: capture.stagePlacements.map((value) => ({ ...value, expectedRuntimeKey: "old" })),
    } } })).toThrow(/영수증/u);
    expect(() => captureStoryNativeStage({ ...input, result: { ...input.result, linkedCharacterCapture: {
      ...capture, elementIds: [input.actors[0].elementId, input.actors[0].elementId],
    } } })).toThrow(/영수증/u);
  });

  it("PNG 치수·CRC·소유권 또는 저장 해시가 바뀌면 복구하지 않는다", () => {
    const snapshot = storyNativeStageTestSnapshot();
    expect(() => parseStoryNativeStageCapture(snapshot.record, { ...snapshot.record.scope, owner: "other" }, snapshot.reference)).toThrow(/계정/u);
    expect(() => parseStoryNativeStageCapture({ ...snapshot.record, composite: { ...snapshot.record.composite, width: 5 } }, snapshot.record.scope)).toThrow(/IHDR/u);
    const bytes = storyNativeStagePngBytes(snapshot.record.composite); bytes[20] ^= 1;
    const damaged = `data:image/png;base64,${btoa(Array.from(bytes, (value) => String.fromCharCode(value)).join(""))}`;
    expect(() => parseStoryNativeStageCapture({ ...snapshot.record, composite: { ...snapshot.record.composite, dataUrl: damaged } }, snapshot.record.scope)).toThrow(/CRC/u);
    expect(() => parseStoryNativeStageCapture({ ...snapshot.record, composite: { ...snapshot.record.composite, dataUrl: storyNativeStageTestPng(9) } }, snapshot.record.scope, snapshot.reference)).toThrow(/영수증/u);
  });
});
