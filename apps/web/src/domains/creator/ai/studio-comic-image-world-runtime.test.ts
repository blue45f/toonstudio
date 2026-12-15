import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createEmptyStudioCharacterBible } from "../studio-character-bible";
import { layoutScenarioPanels, type ScenarioPreviewItem } from "../workspace/scenario-layout";
import { STUDIO_AI_DEFAULT_SETTINGS, type StudioAiResolvedImageReference, type StudioAiResult } from "./studio-ai-client";
import * as studioAiClient from "./studio-ai-client";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import {
  appendScenarioImageCandidate,
  scenarioCandidateReviewStatus,
  scenarioImageInputFingerprint,
  scenarioImageReferenceSignature,
} from "./studio-scenario-candidate-workflow";
import {
  createStudioScenarioImageGenerationExecutors,
  type StudioScenarioImageGenerationContext,
  type StudioScenarioImageGenerationSnapshot,
} from "./studio-scenario-image-generation";
import { prepareStudioComicWorldImageRequest } from "./world/studio-comic-world-image-request";
import { buildCharacterCanonSheet } from "./canon/studio-character-canon";
import { compileCanonScenePrompt } from "./canon/studio-character-canon-prompt";

vi.mock("./world/studio-comic-world-image-request", () => ({ prepareStudioComicWorldImageRequest: vi.fn() }));
const freeImages = vi.hoisted(() => ({
  background: vi.fn<typeof import("./studio-ai-free-image").generateFreeServerBackgroundImage>(),
  references: vi.fn<typeof import("./studio-ai-free-image").generateFreeServerReferenceImage>(),
}));
vi.mock("./studio-ai-free-image", () => ({ generateFreeServerBackgroundImage: freeImages.background, generateFreeServerReferenceImage: freeImages.references }));

type ImageResult = StudioAiResult<{ dataUrl: string; width: number; height: number; model: string }>;
type Flow = "batch" | "regenerate";
const prepareWorld = vi.mocked(prepareStudioComicWorldImageRequest);
const generateImage = vi.fn<(...args: unknown[]) => Promise<ImageResult>>();
const NEW_IMAGE = "data:image/png;base64,fixture-new-image";
const LOCATION_REFERENCE: StudioAiResolvedImageReference = {
  referenceId: "world-location-station", role: "location", label: "새벽 역", dataUrl: "data:image/png;base64,fixture-location",
};
const PLACE: NonNullable<ScenarioPreviewItem["worldPlaceSnapshot"]> = {
  version: 1, ownerId: "owner-a", placeId: "station", instanceId: "station-instance",
  placeRevision: 2, libraryRevision: 4, name: "새벽 역", aliases: ["역"], description: "비 오는 기차역",
  visualAnchors: ["붉은 시계"], referenceImageDigest: `sha256:${"a".repeat(64)}`, capturedAt: "2026-12-09T00:00:00.000Z",
};
const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();

function deferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => { throw new Error("대기 객체 초기화 전 호출"); };
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function session(reviewed = true, canonPrompt?: string) {
  const references = createEmptyStudioAiImageReferenceDocument();
  const signature = scenarioImageReferenceSignature(references.references);
  const panels = layoutScenarioPanels([], 800, 1200, [0, 1, 2].map(index => ({
    imagePrompt: canonPrompt ?? `original-panel-${index}`, dialogue: "",
    ...(canonPrompt === undefined ? { worldPlaceSnapshot: PLACE } : {}),
  }))).panels;
  let preview: StudioScenarioImageGenerationSnapshot | null = {
    items: panels.map((panel, index) => reviewed ? {
      ...appendScenarioImageCandidate(panel, { id: `reviewed-${index}`, imageDataUrl: `data:image/png;base64,reviewed-${index}`,
        inputFingerprint: scenarioImageInputFingerprint(panel, signature), createdAt: "2026-12-09T00:00:00.000Z" }),
      approvedImageCandidateId: `reviewed-${index}`, approvalRevision: 3,
    } : panel),
    nextCanvasH: 1200, characterDescription: "", textAiProvenance: null,
  };
  const original = structuredClone(preview);
  const controllerRef = { current: null as AbortController | null };
  let sequence = 0;
  const context: StudioScenarioImageGenerationContext = {
    collaborationAccessRef: { current: { locked: false } }, scenarioAbortControllerRef: controllerRef,
    scenarioCancelRef: { current: false }, scenarioResult: preview, scenarioBusy: false, scenarioRegeneratingIndex: null,
    aiSettings: { ...STUDIO_AI_DEFAULT_SETTINGS, baseUrl: "https://image-fixture.example.test/v1", imageModel: "fixture-image" },
    personalImageConfigured: true, freeImageModel: null, freeImageReferences: null,
    scenarioImageReferenceDocument: references,
    scenarioImageReferenceResolution: { references: [], missing: [], trackingAssetIds: [], hasCharacterReference: false },
    assetsLoaded: true, assetsLoading: false, characterBible: createEmptyStudioCharacterBible(), activePage: { id: "page-1" },
    // 같은 owner의 티켓은 계속 유효하다. 재로그인은 실제 전역 인증 세대 검사로 차단해야 한다.
    captureStudioMutationTicket: () => ({ authScopeKey: "owner-a", workId: null, accessGeneration: 0, documentGeneration: 0 }),
    canApplyStudioMutation: () => useApp.getState().userId === "owner-a",
    beginScenarioRequest: () => { const controller = new AbortController(); controllerRef.current = controller; return controller; },
    finishScenarioRequest: vi.fn((controller: AbortController) => { if (controllerRef.current === controller) controllerRef.current = null; }),
    beginTrackedStudioAiOperation: vi.fn(() => `operation-${++sequence}`), settleTrackedStudioAiOperation: vi.fn(),
    setScenarioBusy: vi.fn(), setScenarioError: vi.fn(), setScenarioStageLabel: vi.fn(), setScenarioProgress: vi.fn(),
    setScenarioResult: (update) => { preview = typeof update === "function" ? update(preview) : update; },
    setScenarioRegeneratingIndex: vi.fn(),
  };
  return {
    context, original, controllerRef, signature, preview: () => preview,
    run: (flow: Flow, indexes: readonly number[] = [0, 1, 2], overrides: Partial<StudioScenarioImageGenerationContext> = {}) => {
      const executors = createStudioScenarioImageGenerationExecutors({ ...context, ...overrides, scenarioResult: preview });
      return flow === "regenerate" ? executors.executeRegenerateScenarioImage(0)
        : executors.executeGenerateScenarioImages({ indexes, variants: 1 });
    },
  };
}

beforeEach(() => {
  useApp.setState({ userId: "owner-a", authGeneration: 1, sessionToken: "fixture-session-before" });
  generateImage.mockReset().mockResolvedValue({ ok: true, data: { dataUrl: NEW_IMAGE, width: 1024, height: 1024, model: "fixture-image" } });
  vi.spyOn(studioAiClient, "generateBackgroundImage").mockImplementation(generateImage);
  vi.spyOn(studioAiClient, "generateConsistentCharacterImage").mockImplementation(generateImage);
  vi.spyOn(studioAiClient, "generateImageWithRoleReferences").mockImplementation(generateImage);
  prepareWorld.mockReset().mockImplementation(async input => ({ panel: input.panel, references: input.references, worldReferenceIds: [] }));
  freeImages.background.mockReset().mockResolvedValue({ ok: true, data: { dataUrl: NEW_IMAGE, width: 1024, height: 1024, model: "fixture-free" } });
  freeImages.references.mockReset().mockResolvedValue({ ok: true, data: { dataUrl: NEW_IMAGE, width: 1024, height: 1024, model: "fixture-free", referenceCount: 1 } });
});
afterEach(() => { useApp.setState(initialAuth); vi.restoreAllMocks(); });

describe.each(["batch", "regenerate"] as const)("기존 %s 캐논 컷의 공급자 입력 보존", flow => {
  const canonPrompt = compileCanonScenePrompt("A hero reads a letter.", [buildCharacterCanonSheet({
    name: "유진 [대역]", appearance: "검은 단발", outfit: "파란 외투", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null,
    writingGuide: { sourceId: "royal_editor", label: "첨삭하는 인물", speechEndings: ["~군요"], sampleLines: ["반가워요."], forbiddenLines: ["피할 표현"], visualDirection: "편지에 밑줄을 긋는다." },
  })]);
  const free = { personalImageConfigured: false, freeImageModel: "fixture-free", freeImageReferences: null };

  it.each([false, true])("World·compose 포인터가 없어도 캐논 원문과 strict 모드를 전달한다(참조: %s)", async reviewed => {
    const current = session(reviewed, canonPrompt);
    await current.run(flow, [0], { ...free, ...(reviewed ? { freeImageReferences: { model: "fixture-free", maxReferences: 4, maxEdge: 512 } } : {}) });
    expect(prepareWorld).not.toHaveBeenCalled();
    if (reviewed) {
      expect(freeImages.references).toHaveBeenCalledWith(expect.stringContaining(canonPrompt), expect.any(Array), expect.objectContaining({ requireAllReferences: true }));
    } else expect(freeImages.background).toHaveBeenCalledWith(expect.stringContaining(canonPrompt), expect.objectContaining({ preservePrompt: true }));
  });

  it("캐논 컷의 참조 팩을 받을 수 없으면 참조 없는 생성으로 바꾸지 않는다", async () => {
    const current = session(true, canonPrompt);
    await current.run(flow, [0], { ...free, scenarioImageReferenceDocument: { version: 1,
      references: [{ id: "hero", role: "character", asset: { assetId: "hero-asset" } }] } });
    expect(freeImages.background).not.toHaveBeenCalled(); expect(freeImages.references).not.toHaveBeenCalled();
    expect(current.context.setScenarioError).toHaveBeenLastCalledWith(expect.stringContaining("참조를 받을"));
    expect(current.preview()?.items).toEqual(current.original.items);
  });

  it("선택하지 않은 캐논 컷 때문에 일반 컷의 기존 실행을 차단하지 않는다", async () => {
    const current = session(false, canonPrompt);
    current.context.setScenarioResult(previous => previous ? { ...previous,
      items: previous.items.map((panel, index) => index === 0 ? { ...panel, imagePrompt: "A plain scene." } : panel),
    } : previous);
    await current.run(flow, [0], { ...free, scenarioImageReferenceDocument: { version: 1,
      references: [{ id: "hero", role: "character", asset: { assetId: "hero-asset" } }] } });
    expect(freeImages.background).toHaveBeenCalledWith(expect.stringContaining("A plain scene."), expect.objectContaining({ preservePrompt: false }));
    expect(freeImages.references).not.toHaveBeenCalled();
  });

  it("앞 컷과 네 장의 참조를 일부 제외하지 않고 한도 실패 후 기존 후보를 유지한다", async () => {
    const current = session(true, canonPrompt);
    const references: StudioAiResolvedImageReference[] = Array.from({ length: 4 }, (_, index) => ({ referenceId: `style-${index}`, role: "style", dataUrl: "data:image/png;base64,c3R5bGU=" }));
    freeImages.references.mockResolvedValueOnce({ ok: false, code: "invalid_input", error: "참조 한도 초과" });
    await current.run(flow, [0], { ...free, freeImageReferences: { model: "fixture-free", maxReferences: 4, maxEdge: 512 },
      scenarioImageReferenceDocument: { version: 1, references: references.map(reference => ({ id: reference.referenceId, role: reference.role, asset: { assetId: reference.referenceId } })) },
      scenarioImageReferenceResolution: { references, missing: [], trackingAssetIds: references.map(reference => reference.referenceId), hasCharacterReference: false },
    });
    expect(freeImages.references.mock.calls[0]?.[1]).toHaveLength(5);
    expect(freeImages.references.mock.calls[0]?.[2].requireAllReferences).toBe(true);
    expect(freeImages.background).not.toHaveBeenCalled();
    expect(current.preview()?.items[0]?.imagePrompt).toBe(canonPrompt);
    expect(current.preview()?.items[0]?.imageCandidates).toEqual(current.original.items[0]?.imageCandidates);
    expect(current.preview()?.items[0]?.approvedImageCandidateId).toBe(current.original.items[0]?.approvedImageCandidateId);
  });
});

describe.each(["batch", "regenerate"] as const)("실제 %s 이미지 실행의 인증·World 경계", flow => {
  it.each(["authGeneration", "sessionToken"] as const)("같은 owner의 %s 교체 후 늦은 이미지를 반영하거나 다음 컷을 보내지 않는다", async field => {
    const current = session();
    const sent = deferred<void>();
    const response = deferred<ImageResult>();
    generateImage.mockImplementationOnce(() => { sent.resolve(); return response.promise; });
    const running = current.run(flow);
    await sent.promise;
    const controller = current.controllerRef.current;
    if (!controller) throw new Error("이미지 요청이 시작되지 않았습니다.");

    useApp.setState(field === "authGeneration" ? { authGeneration: 2 } : { sessionToken: "fixture-session-after" });
    expect(useApp.getState().userId).toBe("owner-a");
    expect(controller.signal.aborted).toBe(true);
    response.resolve({ ok: true, data: { dataUrl: NEW_IMAGE, width: 1024, height: 1024, model: "fixture-image" } });
    await running;

    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(prepareWorld).toHaveBeenCalledTimes(1);
    expect(current.preview()?.items).toEqual(current.original.items);
    expect(current.context.settleTrackedStudioAiOperation).not.toHaveBeenCalled();
    expect(current.controllerRef.current).toBeNull();
  });

  it("World 준비에서 받은 최신 프롬프트와 장소 참조를 실제 이미지 제공자 인자로 보낸다", async () => {
    const current = session(false);
    prepareWorld.mockImplementation(async input => ({
      panel: { ...input.panel, imagePrompt: "최신 장소 규칙: 붉은 시계와 푸른 지붕" },
      references: [...input.references, LOCATION_REFERENCE], worldReferenceIds: [LOCATION_REFERENCE.referenceId],
    }));

    await current.run(flow, [0]);

    const roleGenerator = vi.mocked(studioAiClient.generateImageWithRoleReferences);
    expect(roleGenerator).toHaveBeenCalledTimes(1);
    const call = roleGenerator.mock.calls[0];
    if (!call) throw new Error("장소 참조 이미지 요청이 없습니다.");
    expect(call[1]).toEqual([LOCATION_REFERENCE]);
    expect(call[2]).toContain("최신 장소 규칙: 붉은 시계와 푸른 지붕");
    expect(call[2]).not.toContain("original-panel-0");
    expect(call[3]?.signal).toBeInstanceOf(AbortSignal);
    expect(current.context.beginTrackedStudioAiOperation).toHaveBeenCalledWith("scenario-image", expect.objectContaining({
      references: [{ assetId: LOCATION_REFERENCE.referenceId }],
    }));
    expect(current.preview()?.items[0]?.imageDataUrl).toBe(NEW_IMAGE);
  });

  it.each(["장소 참조의 사용 권한이 철회됐어요.", "장소와 인물 참조 한도를 초과했어요."])("World 준비 실패는 제공자를 호출하지 않고 기존 후보를 보존한다: %s", async message => {
    const current = session();
    prepareWorld.mockRejectedValue(new Error(message));

    await current.run(flow);

    expect(generateImage).not.toHaveBeenCalled();
    expect(current.context.beginTrackedStudioAiOperation).not.toHaveBeenCalled();
    expect(current.preview()?.items).toEqual(current.original.items);
    expect(current.context.setScenarioError).toHaveBeenLastCalledWith(message);
    expect(current.controllerRef.current).toBeNull();
  });
});

describe("일괄 생성 중 현재 World 권한과 후보 유효성", () => {
  it("각 컷에서 World 준비를 다시 호출하고 그 컷의 최신 규칙과 참조를 사용한다", async () => {
    const current = session(false);
    let revision = 0;
    prepareWorld.mockImplementation(async input => {
      revision++;
      const reference = { ...LOCATION_REFERENCE, referenceId: `world-location-${revision}` };
      return { panel: { ...input.panel, imagePrompt: `latest-world-${revision}` }, references: [reference], worldReferenceIds: [reference.referenceId] };
    });

    await current.run("batch");

    expect(prepareWorld).toHaveBeenCalledTimes(3);
    const calls = vi.mocked(studioAiClient.generateImageWithRoleReferences).mock.calls;
    expect(calls).toHaveLength(3);
    calls.forEach((call, index) => {
      expect(prepareWorld.mock.calls[index]?.[0].panel.imagePrompt).toBe(`original-panel-${index}`);
      expect(call[2]).toContain(`latest-world-${index + 1}`);
      expect(call[1]).toEqual([expect.objectContaining({ referenceId: `world-location-${index + 1}` })]);
    });
  });

  it("첫 컷 뒤 권한이 철회되면 두 번째 제공자 요청과 이후 컷 준비를 중단한다", async () => {
    const current = session();
    prepareWorld.mockImplementationOnce(async input => ({ panel: input.panel, references: [LOCATION_REFERENCE], worldReferenceIds: [LOCATION_REFERENCE.referenceId] }))
      .mockRejectedValue(new Error("장소 참조 권한이 변경됐어요."));

    await current.run("batch");

    expect(prepareWorld).toHaveBeenCalledTimes(2);
    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(current.preview()?.items[0]?.imageDataUrl).toBe(NEW_IMAGE);
    expect(current.preview()?.items.slice(1)).toEqual(current.original.items.slice(1));
    expect(current.context.setScenarioError).toHaveBeenLastCalledWith("장소 참조 권한이 변경됐어요.");
    expect(current.controllerRef.current).toBeNull();
  });

  it.each([
    { field: "장소 버전", patch: { placeRevision: PLACE.placeRevision + 1 } },
    { field: "자료실 버전", patch: { libraryRevision: PLACE.libraryRevision + 1 } },
    { field: "참조 이미지 digest", patch: { referenceImageDigest: `sha256:${"b".repeat(64)}` } },
  ])("$field 변경은 실제 실행으로 만든 후보를 stale로 판정한다", async ({ patch }) => {
    const current = session(false);
    await current.run("regenerate");
    const generated = current.preview()?.items[0];
    if (!generated?.worldPlaceSnapshot) throw new Error("World 장소가 연결된 생성 후보가 없습니다.");
    expect(scenarioCandidateReviewStatus(generated, current.signature)).toBe("unapproved");

    const changed: ScenarioPreviewItem = { ...generated, worldPlaceSnapshot: { ...generated.worldPlaceSnapshot, ...patch } };

    expect(scenarioCandidateReviewStatus(changed, current.signature)).toBe("stale");
    expect(changed.imageCandidates).toBe(generated.imageCandidates);
    expect(changed.imageDataUrl).toBe(NEW_IMAGE);
    expect(scenarioCandidateReviewStatus(generated, current.signature)).toBe("unapproved");
  });
});
