import { Mesh, MeshBasicMaterial, Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { characterFaceHeadStyleSignature } from "./character-face-head-materials";
import { publishCharacterFaceRenderSource, readCharacterFaceRenderSource, subscribeCharacterFaceRenderSource } from "./character-face-render-source";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { renderCharacterFaceThumbnail } from "./character-sculpt-face-thumbnail";
import { enqueueCharacterShaperOffscreenJob } from "./character-sculpt-offscreen-renderer";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";

import type { CharacterFaceRenderRequest } from "./character-face-render-plan";

const live = new Mesh(undefined, new MeshBasicMaterial());
const calls = vi.hoisted(() => ({
  draw: vi.fn(), refresh: vi.fn(), dispose: vi.fn(), reset: vi.fn(),
  encode: vi.fn(async (): Promise<string | null> => "data:image/webp,face"),
}));

// 실제 직렬 큐·재질 계산·LRU를 유지하고 모델 복제와 GPU 그리기만 대역으로 둔다.
vi.mock("./character-face-head-materials", async load => {
  const real = await load<typeof import("./character-face-head-materials")>();
  return { ...real, characterFaceHeadStyleSignature: vi.fn(real.characterFaceHeadStyleSignature) };
});
vi.mock("./character-face-head-clone", () => ({
  buildCharacterFaceHeadClone: () => ({
    status: "ready",
    clone: {
      root: new Object3D(), normalizedHead: new Object3D(), meshPairs: new Map([[new Object3D(), live]]),
      landmarks: {
        frontSign: 1, eyeCenter: [0, 0.058, 0.075], eyeHalfWidth: 0.069, eyeHalfHeight: 0.02,
        chinY: -0.034, crownY: 0.206, headCenter: [0, 0.09, 0], headHalfWidth: 0.104, faceFront: 0.104,
      },
      expressions: new Map([["happy", { isBinary: false }], ["blink", { isBinary: true }]]),
      refreshMaterials: calls.refresh, dispose: calls.dispose,
    },
  }),
  applyCharacterFaceHeadScale: vi.fn(),
  applyCharacterFaceHeadState: () => () => undefined,
}));
vi.mock("./character-sculpt-offscreen-renderer", async load => ({
  ...await load<typeof import("./character-sculpt-offscreen-renderer")>(),
  acquireCharacterShaperOffscreenRenderer: () => ({ clear: vi.fn(), render: calls.draw, domElement: {} }),
  encodeCharacterShaperCanvas: calls.encode,
  resetCharacterShaperOffscreenRenderer: calls.reset,
}));

const base = { face: DEFAULT_AVATAR_FORGE_STATE.face, semanticMorphs: {}, irisColor: null, expressionWeights: {} };
const request = (key: string, modelKey = "main"): CharacterFaceRenderRequest => ({
  key, modelKey, kind: "eyes", entryId: "eyes:cat", base, state: base,
});
function publish(modelKey: string) {
  publishCharacterFaceRenderSource({
    modelKey, vrm: createAuthoringPoseVrm(), faceController: null, profile: EMPTY_CHARACTER_CAPABILITY_PROFILE,
    snapshot: {
      forgeFace: base.face, semanticMorphs: {}, hairStyle: "none", hairBangStyle: "full",
      hairReplaceOriginal: false, hairBaseColor: "#2b2320", hairTipColor: "#4a3b33", proportionPresetId: null,
      bodyPresetId: "balanced", wardrobe: {}, propIds: [], activePoseId: null, activeExpressionId: null,
      expressionWeights: {}, customColors: {}, irisColor: null, handSide: "both", lastHandPoseType: null,
    },
    recipe: createEmptyCharacterRecipe(),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => queueMicrotask(() => fn(0)));
  live.material.color.set("#fedeca");
  publish("main");
});
afterEach(async () => {
  publishCharacterFaceRenderSource(null);
  await enqueueCharacterShaperOffscreenJob(() => undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("얼굴 카드의 재질과 사진 수명", () => {
  it("모프가 없거나 이진 표정이 열리지 않으면 같은 무표정 사진을 반복하지 않는다", async () => {
    const expression = (key: string, expressionWeights: Record<string, number>): CharacterFaceRenderRequest => ({
      ...request(key), kind: "expression", entryId: "expression:" + key, state: { ...base, expressionWeights },
    });
    for (const item of [expression("absent", { surprised: 1 }), expression("partial", { blink: 0.3 })]) {
      expect(await renderCharacterFaceThumbnail(item)).toMatchObject({ status: "unsupported" });
    }
    expect(calls.draw).not.toHaveBeenCalled();
    for (const item of [expression("joy", { happy: 1 }), expression("neutral", {})]) {
      expect(await renderCharacterFaceThumbnail(item)).toMatchObject({ status: "rendered" });
    }
    expect(calls.draw).toHaveBeenCalledTimes(2);
  });

  it("적용 중 대기열과 재질 검사를 멈추고 같은 리그가 돌아오면 머리와 사진을 재사용한다", async () => {
    const source = readCharacterFaceRenderSource();
    if (!source) throw new Error("얼굴 모델이 필요해요.");
    const visible = new AbortController();
    const eyes = request("eyes");
    const photo = await renderCharacterFaceThumbnail(eyes, visible.signal);
    expect(calls.draw).toHaveBeenCalledOnce();
    const queued = renderCharacterFaceThumbnail(request("nose"));
    publishCharacterFaceRenderSource({ ...source, suspended: true });
    expect(vi.getTimerCount()).toBe(0);
    expect(await queued).toEqual({ status: "cancelled" });
    expect(await renderCharacterFaceThumbnail(eyes)).toEqual({ status: "cancelled" });
    expect(await renderCharacterFaceThumbnail(request("mouth"))).toEqual({ status: "cancelled" });
    expect(calls.draw).toHaveBeenCalledOnce();
    publishCharacterFaceRenderSource(source);
    expect(vi.getTimerCount()).toBe(1);
    expect(await renderCharacterFaceThumbnail(eyes, visible.signal)).toEqual(photo);
    expect(calls.draw).toHaveBeenCalledOnce();
    expect(calls.dispose).not.toHaveBeenCalled();
    expect(calls.reset).not.toHaveBeenCalled();
    visible.abort();
  });

  it("중간 피부색은 건너뛰고 적용을 마친 색만 다시 그리며 닫으면 대기 중인 머리도 해제한다", async () => {
    const source = readCharacterFaceRenderSource();
    if (!source) throw new Error("얼굴 모델이 필요해요.");
    const signal = new AbortController();
    const eyes = request("eyes");
    await renderCharacterFaceThumbnail(eyes, signal.signal);
    publishCharacterFaceRenderSource({ ...source, suspended: true });
    vi.mocked(characterFaceHeadStyleSignature).mockClear();
    live.material.color.set("#dca579");
    vi.advanceTimersByTime(4_000);
    expect(characterFaceHeadStyleSignature).not.toHaveBeenCalled();
    live.material.color.set("#f5d4bc");
    publishCharacterFaceRenderSource(source);
    await renderCharacterFaceThumbnail(eyes, signal.signal);
    expect(calls.draw).toHaveBeenCalledTimes(2);
    expect(calls.refresh).toHaveBeenCalledOnce();
    publishCharacterFaceRenderSource({ ...source, suspended: true });
    publishCharacterFaceRenderSource(null);
    await enqueueCharacterShaperOffscreenJob(() => undefined);
    expect(calls.dispose).toHaveBeenCalledOnce();
    expect(calls.reset).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    signal.abort();
  });

  it("마지막 카드가 사라지면 점검을 멈추고, 복귀하면 바뀐 피부색으로 한 번만 그린다", async () => {
    const a = new AbortController(), b = new AbortController();
    const entry = request("eyes");
    await renderCharacterFaceThumbnail(entry, a.signal);
    await renderCharacterFaceThumbnail(entry, b.signal);
    expect(calls.draw).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    a.abort();
    vi.mocked(characterFaceHeadStyleSignature).mockClear();
    vi.advanceTimersByTime(2_000);
    expect(characterFaceHeadStyleSignature).toHaveBeenCalledOnce();
    b.abort();
    expect(vi.getTimerCount()).toBe(0);
    live.material.color.set("#ad6a49");
    vi.advanceTimersByTime(10_000);
    expect(characterFaceHeadStyleSignature).toHaveBeenCalledOnce();
    const c = new AbortController();
    calls.encode.mockResolvedValueOnce("data:image/webp,tan");
    const photo = { status: "rendered", url: "data:image/webp,tan" };
    expect(await renderCharacterFaceThumbnail(entry, c.signal)).toEqual(photo);
    expect(await renderCharacterFaceThumbnail(entry, c.signal)).toEqual(photo);
    expect(calls.refresh).toHaveBeenCalledOnce();
    expect(calls.draw).toHaveBeenCalledTimes(2);
    const revision = vi.fn();
    const unsubscribe = subscribeCharacterFaceRenderSource(revision);
    live.material.color.set("#fedeca");
    vi.advanceTimersByTime(4_000);
    expect(revision).toHaveBeenCalledOnce();
    unsubscribe();
    // 원래 스타일로 되돌릴 때는 남겨 둔 유효 사진을 쓴다.
    expect(await renderCharacterFaceThumbnail(entry, c.signal)).toMatchObject({ url: "data:image/webp,face" });
    expect(calls.draw).toHaveBeenCalledTimes(2);
    c.abort();
  });

  it("스크롤로 큐에서 취소한 새 카드는 재질을 계산하지 않고 같은 모델로 복귀하면 점검을 이어 간다", async () => {
    const a = new AbortController(), b = new AbortController();
    await renderCharacterFaceThumbnail(request("eyes"), a.signal);
    vi.mocked(characterFaceHeadStyleSignature).mockClear();
    const queued = renderCharacterFaceThumbnail(request("mouth"), b.signal);
    b.abort();
    expect(await queued).toEqual({ status: "cancelled" });
    expect(characterFaceHeadStyleSignature).not.toHaveBeenCalled();
    const source = readCharacterFaceRenderSource();
    publishCharacterFaceRenderSource(null);
    expect(vi.getTimerCount()).toBe(0);
    publishCharacterFaceRenderSource(source);
    await enqueueCharacterShaperOffscreenJob(() => undefined);
    expect(vi.getTimerCount()).toBe(1);
    expect(calls.dispose).not.toHaveBeenCalled();
    a.abort();
  });

  it("96개까지만 보관하며 최근 다시 열어 본 사진부터 남긴다", async () => {
    for (let index = 0; index < 96; index++) await renderCharacterFaceThumbnail(request(String(index)));
    await renderCharacterFaceThumbnail(request("0"));
    await renderCharacterFaceThumbnail(request("96"));
    await renderCharacterFaceThumbnail(request("0"));
    expect(calls.draw).toHaveBeenCalledTimes(97);
    await renderCharacterFaceThumbnail(request("1"));
    expect(calls.draw).toHaveBeenCalledTimes(98);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["숨김", "재질 변경", "모델 교체", "원고 복원"])("인코딩 중 %s 이후 도착한 사진을 쓰지 않는다", async reason => {
    const controller = new AbortController();
    const started = Promise.withResolvers<void>();
    const encoded = Promise.withResolvers<string>();
    calls.encode.mockImplementationOnce(() => { started.resolve(); return encoded.promise; });
    const first = renderCharacterFaceThumbnail(request("eyes"), controller.signal);
    await started.promise;
    const source = readCharacterFaceRenderSource();
    if (!source) throw new Error("얼굴 모델이 필요해요.");
    if (reason === "숨김") controller.abort();
    if (reason === "원고 복원") publishCharacterFaceRenderSource({ ...source, suspended: true });
    if (reason === "재질 변경") live.material.color.set("#ad6a49");
    if (reason === "모델 교체") publish("other");
    encoded.resolve("data:image/webp,stale");
    expect(await first).toEqual({ status: "cancelled" });
    controller.abort();
    if (reason === "원고 복원") publishCharacterFaceRenderSource(source);
    const next = request("eyes", reason === "모델 교체" ? "other" : "main");
    expect(await renderCharacterFaceThumbnail(next)).toMatchObject({ url: "data:image/webp,face" });
    expect(calls.draw).toHaveBeenCalledTimes(2);
    if (reason === "모델 교체") {
      expect(calls.dispose).toHaveBeenCalledOnce();
      expect(calls.reset).toHaveBeenCalledOnce();
      expect(await renderCharacterFaceThumbnail(request("eyes"))).toEqual({ status: "cancelled" });
    }
  });
});
