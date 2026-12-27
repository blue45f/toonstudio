import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyStudioCharacterBible } from "../studio-character-bible";
import { layoutScenarioPanels } from "../workspace/scenario-layout";

import { STUDIO_AI_DEFAULT_SETTINGS, type StudioAiResult } from "./studio-ai-client";
import * as studioAiClient from "./studio-ai-client";
import * as studioAiFreeImage from "./studio-ai-free-image";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import { createEmptyStudioAiProvenanceDocument, serializeStudioAiProvenanceDocument } from "./studio-ai-provenance";
import { recordPendingStudioAiOperation, settleStudioAiOperation } from "./studio-ai-provenance-recorder";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { inspectStudioComicPageVersions } from "./studio-comic-page-versions";
import {
  createStudioScenarioImageGenerationExecutors,
  type StudioScenarioImageGenerationContext,
  type StudioScenarioImageGenerationSnapshot,
} from "./studio-scenario-image-generation";

const generateImage = vi.fn();

const ORIGINAL_IMAGE = "data:image/png;base64,original-reviewed-image";
const REPLACEMENT_IMAGE = "data:image/png;base64,new-reviewed-image";
const ORIGINAL_PROVENANCE = {
  action: "generated" as const,
  provider: "original.example.test",
  model: "original-model",
  transport: "byok" as const,
  promptVersion: 1 as const,
  createdAt: "2026-09-08T00:00:00.000Z",
};

function session(mode: "background" | "character" | "role" = "background", hasImage = true) {
  const panels = layoutScenarioPanels([], 800, 1_200, [
    { imagePrompt: "private replacement prompt", dialogue: "" },
    { imagePrompt: "second scene", dialogue: "" },
  ]).panels;
  let preview: StudioScenarioImageGenerationSnapshot | null = {
    items: panels.map((panel, index) => ({
      ...panel,
      ...(hasImage && index === 0 ? { imageDataUrl: ORIGINAL_IMAGE, imageProvenance: ORIGINAL_PROVENANCE } : {}),
      ...(mode === "character" && index === 1 ? { imageDataUrl: "data:image/png;base64,character", imageProvenance: ORIGINAL_PROVENANCE } : {}),
    })),
    nextCanvasH: 1_200,
    characterDescription: "",
    textAiProvenance: { ...ORIGINAL_PROVENANCE },
  };
  const original = structuredClone(preview);
  let ledger = createEmptyStudioAiProvenanceDocument();
  let sequence = 0;
  const controllerRef = { current: null as AbortController | null };
  const context: StudioScenarioImageGenerationContext = {
    collaborationAccessRef: { current: { locked: false } },
    scenarioAbortControllerRef: controllerRef,
    scenarioCancelRef: { current: false },
    scenarioResult: preview,
    scenarioBusy: false,
    scenarioRegeneratingIndex: null,
    aiSettings: { ...STUDIO_AI_DEFAULT_SETTINGS, baseUrl: "https://replacement.example.test/v1", apiKey: "test-only", imageModel: "replacement-model" },
    freeImageModel: null,
    freeImageReferences: null,
    scenarioImageReferenceDocument: createEmptyStudioAiImageReferenceDocument(),
    scenarioImageReferenceResolution: {
      references: mode === "role" ? [{ referenceId: "style-1", role: "style", dataUrl: "data:image/png;base64,style" }] : [],
      missing: [], trackingAssetIds: mode === "role" ? ["style-1"] : [], hasCharacterReference: false,
    },
    assetsLoaded: true,
    assetsLoading: false,
    characterBible: createEmptyStudioCharacterBible(),
    activePage: { id: "page-1" },
    captureStudioMutationTicket: () => ({ authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 }),
    canApplyStudioMutation: () => true,
    beginScenarioRequest: () => {
      controllerRef.current = new AbortController();
      return controllerRef.current;
    },
    finishScenarioRequest: vi.fn((controller: AbortController) => {
      if (controllerRef.current === controller) controllerRef.current = null;
    }),
    beginTrackedStudioAiOperation: (scope, input) => {
      const id = `${scope}-${++sequence}`;
      ledger = recordPendingStudioAiOperation(ledger, { ...input, id });
      return id;
    },
    settleTrackedStudioAiOperation: (id, result, options) => {
      ledger = settleStudioAiOperation(ledger, id, result, options);
    },
    setScenarioBusy: vi.fn(),
    setScenarioError: vi.fn(),
    setScenarioStageLabel: vi.fn(),
    setScenarioProgress: vi.fn(),
    setScenarioResult: (update) => { preview = typeof update === "function" ? update(preview) : update; },
    setScenarioRegeneratingIndex: vi.fn(),
  };
  return {
    context,
    original,
    controllerRef,
    preview: () => preview,
    ledger: () => ledger,
    regenerate: () => createStudioScenarioImageGenerationExecutors({ ...context, scenarioResult: preview }).executeRegenerateScenarioImage(0),
    generate: (request?: Parameters<ReturnType<typeof createStudioScenarioImageGenerationExecutors>["executeGenerateScenarioImages"]>[0]) =>
      createStudioScenarioImageGenerationExecutors({ ...context, scenarioResult: preview }).executeGenerateScenarioImages(request),
  };
}

const generateFreeImage = vi.fn();
const generateFreeReferenceImage = vi.fn();
const KLEIN_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const FREE_REFERENCES = { model: KLEIN_MODEL, maxReferences: 4, maxEdge: 512 };

beforeEach(() => {
  generateImage.mockReset();
  generateFreeImage.mockReset();
  generateFreeReferenceImage.mockReset();
  vi.spyOn(studioAiClient, "generateBackgroundImage").mockImplementation(generateImage);
  vi.spyOn(studioAiClient, "generateConsistentCharacterImage").mockImplementation(generateImage);
  vi.spyOn(studioAiClient, "generateImageWithRoleReferences").mockImplementation(generateImage);
  vi.spyOn(studioAiFreeImage, "generateFreeServerBackgroundImage").mockImplementation(generateFreeImage);
  vi.spyOn(studioAiFreeImage, "generateFreeServerReferenceImage").mockImplementation(generateFreeReferenceImage);
});
afterEach(() => vi.restoreAllMocks());

describe("페이지 제작 묶음 기록", () => {
  const completeImage = { ok: true, data: { dataUrl: "data:image/png;base64,cGFnZQ==" } } as const;
  const versions = (current: ReturnType<typeof session>) => inspectStudioComicPageVersions({
    ...createStudioAiComicDirectorSession({ id: "generated-page" }), scenes: current.preview()?.items ?? [],
  })[0]?.versions ?? [];

  it("같은 배치의 변형을 모든 컷에 공통으로 기록하고 다음 제작과 구분한다", async () => {
    const current = session("background", false);
    generateImage.mockResolvedValue(completeImage);
    await current.generate({ indexes: [0, 1], variants: 2 });
    const first = current.preview()?.items[0]?.imageCandidates?.map(candidate => candidate.generationBatchId);
    const second = current.preview()?.items[1]?.imageCandidates?.map(candidate => candidate.generationBatchId);
    expect(first).toHaveLength(2);
    expect(first).toEqual(second);
    expect(new Set(first).size).toBe(2);
    expect(versions(current)).toHaveLength(2);
    await current.generate({ indexes: [0, 1], variants: 1 });
    expect(versions(current)).toHaveLength(3);
    expect(current.preview()?.items[0]?.imageCandidates?.at(-1)?.generationBatchId).not.toBe(first?.[0]);
    expect(generateImage).toHaveBeenCalledTimes(6);
  });

  it.each(["failure", "cancellation"])("마지막 컷의 %s를 완성된 페이지 버전으로 표시하지 않는다", async kind => {
    const current = session("background", false);
    generateImage.mockResolvedValueOnce(completeImage).mockImplementationOnce(async () => {
      if (kind === "cancellation") { current.controllerRef.current?.abort(); return completeImage; }
      return { ok: false, code: "http_error", error: "마지막 컷 실패" };
    });
    await current.generate({ indexes: [0, 1], variants: 1 });
    expect(current.preview()?.items[0]?.imageCandidates).toHaveLength(1);
    expect(current.preview()?.items[1]?.imageCandidates).toBeUndefined();
    expect(versions(current)).toEqual([]);
  });

  it("한 컷 재생성은 실제 operation ID를 기록하며 여러 컷의 페이지 완료로 만들지 않는다", async () => {
    const current = session("background", false);
    generateImage.mockResolvedValue(completeImage);
    await current.regenerate();
    const candidate = current.preview()?.items[0]?.imageCandidates?.[0];
    expect(candidate?.generationBatchId).toBe(current.ledger().operations[0]?.id);
    expect(candidate?.generationBatchId).toBe(candidate?.id);
    expect(versions(current)).toEqual([]);
  });
});

describe("개인 이미지 키가 없을 때의 무료 이미지 경로", () => {
  function freeSession(
    mode: "background" | "role" = "background",
    freeImageModel: string | null = "@cf/black-forest-labs/flux-1-schnell",
    freeImageReferences: StudioScenarioImageGenerationContext["freeImageReferences"] = null,
    hasImage = false,
  ) {
    const current = session(mode, hasImage);
    const context: StudioScenarioImageGenerationContext = {
      ...current.context,
      aiSettings: { ...current.context.aiSettings, apiKey: "" },
      freeImageModel,
      freeImageReferences,
    };
    const executors = () => createStudioScenarioImageGenerationExecutors({ ...context, scenarioResult: current.preview() });
    return {
      ...current,
      context,
      generate: (request?: Parameters<ReturnType<typeof createStudioScenarioImageGenerationExecutors>["executeGenerateScenarioImages"]>[0]) =>
        executors().executeGenerateScenarioImages(request),
      regenerate: (index = 0) => executors().executeRegenerateScenarioImage(index),
    };
  }

  it("서버 무료 이미지 AI로 그리고, 참조를 받지 않는 서버면 참조 없이 보내며 출처를 서버 경로로 남긴다", async () => {
    const current = freeSession("role");
    generateFreeImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: "flux" } });

    await current.regenerate();

    expect(generateFreeImage).toHaveBeenCalledTimes(1);
    expect(generateFreeReferenceImage).not.toHaveBeenCalled();
    expect(generateImage).not.toHaveBeenCalled();
    expect(current.ledger().operations[0]).toMatchObject({
      status: "succeeded",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      transport: "server",
      task: "background-image",
    });
    expect(current.preview()?.items[0]?.imageDataUrl).toBe(REPLACEMENT_IMAGE);
    // 무료 모델이 잘라도 이 컷의 장면이 남도록 장면 설명을 맨 앞에 둔다.
    expect(String(generateFreeImage.mock.calls[0]?.[0]).startsWith("private replacement prompt")).toBe(true);
  });

  it("무료 이미지 AI도 쓸 수 없으면 아무 요청도 보내지 않는다", async () => {
    const current = freeSession("background", null);
    await current.regenerate();
    await current.generate();
    expect(generateFreeImage).not.toHaveBeenCalled();
    expect(generateImage).not.toHaveBeenCalled();
  });

  it("하루 장수가 소진되면 남은 컷을 보내지 않고 멈춘 뒤 이유를 알린다", async () => {
    const current = freeSession();
    generateFreeImage.mockResolvedValue({ ok: false, code: "free_exhausted", error: "오늘 만들 수 있는 무료 이미지를 모두 만들었어요." });

    await current.generate();

    expect(generateFreeImage).toHaveBeenCalledTimes(1);
    expect(current.context.setScenarioError).toHaveBeenLastCalledWith("오늘 만들 수 있는 무료 이미지를 모두 만들었어요.");
    expect(current.controllerRef.current).toBeNull();
  });

  it("서버가 캐릭터 참조를 받으면 참조 팩을 함께 보내고 출처를 참조 모델로 남긴다", async () => {
    const current = freeSession("role", "@cf/black-forest-labs/flux-1-schnell", FREE_REFERENCES);
    generateFreeReferenceImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: KLEIN_MODEL, referenceCount: 1 } });

    await current.regenerate();

    expect(generateFreeImage).not.toHaveBeenCalled();
    expect(generateImage).not.toHaveBeenCalled();
    const [prompt, references, options] = generateFreeReferenceImage.mock.calls[0] ?? [];
    expect(String(prompt).startsWith("private replacement prompt")).toBe(true);
    expect(references).toEqual([{ referenceId: "style-1", role: "style", dataUrl: "data:image/png;base64,style" }]);
    expect(options).toMatchObject({ maxReferences: 4, maxEdge: 512 });
    expect(current.ledger().operations[0]).toMatchObject({
      status: "succeeded",
      provider: "cloudflare",
      model: KLEIN_MODEL,
      transport: "server",
      task: "image-edit",
    });
  });

  it("참조 팩이 없어도 앞 장면 이미지를 캐릭터 연속성 참조로 보낸다", async () => {
    const current = freeSession("background", "@cf/black-forest-labs/flux-1-schnell", FREE_REFERENCES, true);
    generateFreeReferenceImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: KLEIN_MODEL, referenceCount: 1 } });

    await current.regenerate(1);

    const [, references] = generateFreeReferenceImage.mock.calls[0] ?? [];
    expect(references).toMatchObject([
      { referenceId: "scenario-preview-character-reference", role: "character", dataUrl: ORIGINAL_IMAGE },
    ]);
    expect(current.ledger().operations[0]).toMatchObject({ model: KLEIN_MODEL, task: "character-image" });
  });

  it("서버가 참조를 받지 않으면 일괄 생성도 참조 없이 무료 생성으로 그린다", async () => {
    const current = freeSession("role");
    generateFreeImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: "flux" } });

    await current.generate();

    expect(generateFreeReferenceImage).not.toHaveBeenCalled();
    expect(generateFreeImage).toHaveBeenCalled();
    expect(current.context.setScenarioStageLabel).toHaveBeenCalledWith("무료 이미지 AI로 장면 이미지 생성 중 · 참조 이미지 없이 1024×1024");
  });

  it("무료 이미지 일괄 생성과 한 컷 재생성 모두 panel.continuity 연속성 앵커를 포함하고 컷 설명을 맨 앞에 둔다", async () => {
    const continuity = {
      characterNames: ["하늘"],
      location: "옥상 정원",
      time: "노을 질 무렵",
      costumes: { 하늘: "검은 코트" },
      props: { 우산: "투명 우산" },
    };
    const current = freeSession("background", "@cf/black-forest-labs/flux-1-schnell", null, false);
    current.context.setScenarioResult((previous) => previous && {
      ...previous,
      items: previous.items.map((item, idx) => ({
        ...item,
        imagePrompt: `Cut ${idx + 1} rooftop rain`,
        continuity,
      })),
    });
    vi.spyOn(studioAiFreeImage, "translateFreeImageBatchPrompts").mockResolvedValue(new Map());
    generateFreeImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: "flux" } });

    await current.generate();
    expect(generateFreeImage).toHaveBeenCalledTimes(2);
    for (const [idx, call] of generateFreeImage.mock.calls.entries()) {
      const prompt = String(call?.[0]);
      expect(prompt.startsWith(`Cut ${idx + 1} rooftop rain`)).toBe(true);
      expect(prompt).toContain("[이 컷의 연속성]");
      for (const anchor of ["하늘", "옥상 정원", "노을 질 무렵", "검은 코트", "투명 우산"]) {
        expect(prompt).toContain(anchor);
      }
    }

    generateFreeImage.mockClear();
    await current.regenerate(0);
    expect(generateFreeImage).toHaveBeenCalledTimes(1);
    const singlePrompt = String(generateFreeImage.mock.calls[0]?.[0]);
    expect(singlePrompt.startsWith("Cut 1 rooftop rain")).toBe(true);
    expect(singlePrompt).toContain("[이 컷의 연속성]");
    expect(singlePrompt).toContain("옥상 정원");
    expect(singlePrompt).toContain("검은 코트");
    expect(singlePrompt).toContain("투명 우산");
  });

  it("무료 이미지 다중 컷 일괄 생성은 비라틴 프롬프트를 사전 1회 배치 번역하고 컷별 번역 요청을 막는다", async () => {
    const batchTranslate = vi.spyOn(studioAiFreeImage, "translateFreeImageBatchPrompts").mockResolvedValue(new Map());
    const current = freeSession("background", "@cf/black-forest-labs/flux-1-schnell", null, false);
    current.context.setScenarioResult((previous) => previous && {
      ...previous,
      items: previous.items.map((item, idx) => ({ ...item, imagePrompt: `${idx + 1}번 컷 비 오는 밤 골목` })),
    });
    generateFreeImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE, width: 1024, height: 1024, model: "flux" } });

    await current.generate();

    expect(batchTranslate).toHaveBeenCalledTimes(1);
    expect(generateFreeImage).toHaveBeenCalledTimes(2);
    expect(generateFreeImage.mock.calls[0]?.[1]).toMatchObject({ skipTranslation: true });
    expect(generateFreeImage.mock.calls[1]?.[1]).toMatchObject({ skipTranslation: true });
  });
});

describe("reviewed scenario image replacement integrity", () => {
  it("원고 권한과 선택 컷을 확인한 뒤 실제 제작을 시작할 때만 디렉터를 한 번 전환한다", async () => {
    const { context } = session();
    const onStarted = vi.fn();
    const request = { indexes: [1], variants: 2 } as const;
    await createStudioScenarioImageGenerationExecutors({
      ...context, collaborationAccessRef: { current: { locked: true } },
    }).executeGenerateScenarioImages(request, onStarted);
    expect(onStarted).not.toHaveBeenCalled();
    const executor = createStudioScenarioImageGenerationExecutors(context);
    await executor.executeGenerateScenarioImages({ indexes: [], variants: 2 }, onStarted);
    expect(onStarted).not.toHaveBeenCalled();
    generateImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE } });
    await executor.executeGenerateScenarioImages(request, onStarted);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(generateImage).toHaveBeenCalledTimes(2);
  });
  it.each(["background", "character", "role"] as const)("retains the reviewed image and its exact provenance when %s replacement fails", async (mode) => {
    const current = session(mode);
    let resolve!: (result: StudioAiResult<{ dataUrl: string }>) => void;
    generateImage.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const running = current.regenerate();

    expect(current.preview()?.items[0]).toEqual(current.original.items[0]);
    await vi.waitFor(() => expect(current.ledger().operations[0]?.status).toBe("pending"));
    resolve({ ok: false, code: "http_error", error: "새 이미지 생성에 실패했어요." });
    await running;

    expect(current.preview()?.items[0]).toEqual({ ...current.original.items[0], imageError: "새 이미지 생성에 실패했어요." });
    expect(current.preview()?.items[1]).toEqual(current.original.items[1]);
    expect(current.original.items[0]?.imageDataUrl).toBe(ORIGINAL_IMAGE);
    expect(current.ledger().operations[0]).toMatchObject({ status: "failed", model: "replacement-model" });
    expect(serializeStudioAiProvenanceDocument(current.ledger())).not.toContain("private replacement prompt");
    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(current.controllerRef.current).toBeNull();
    expect(current.context.setScenarioRegeneratingIndex).toHaveBeenLastCalledWith(null);
  });

  it("replaces image and provenance together only after a later explicit retry succeeds", async () => {
    const current = session();
    generateImage.mockResolvedValueOnce({ ok: false, code: "http_error", error: "다시 시도해 주세요." });
    await current.regenerate();
    expect(current.preview()?.items[0]?.imageDataUrl).toBe(ORIGINAL_IMAGE);

    generateImage.mockResolvedValueOnce({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE } });
    await current.regenerate();

    expect(current.preview()?.items[0]).toMatchObject({
      imageDataUrl: REPLACEMENT_IMAGE,
      imageProvenance: { provider: "replacement.example.test", model: "replacement-model" },
    });
    expect(current.preview()?.items[0]?.imageCandidates).toHaveLength(2);
    expect(current.preview()?.items[0]?.imageCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ imageDataUrl: ORIGINAL_IMAGE }),
        expect.objectContaining({
          imageDataUrl: REPLACEMENT_IMAGE,
          qualityProfile: "balanced",
          variationStrategy: "directorial",
          variationLabel: "기본 연출",
        }),
      ]),
    );
    expect(current.preview()?.items[0]?.imageError).toBeUndefined();
    expect(current.preview()?.items[1]).toEqual(current.original.items[1]);
    expect(current.ledger().operations.map((operation) => operation.status).sort()).toEqual(["failed", "succeeded"]);
    expect(generateImage).toHaveBeenCalledTimes(2);
  });

  it("routes selected final-quality coverage recipes into provider prompts and candidate metadata", async () => {
    const current = session("background", false);
    generateImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE } });

    await current.generate({
      indexes: [0],
      variants: 2,
      qualityProfile: "final",
      variationStrategy: "coverage",
    });

    expect(generateImage).toHaveBeenCalledTimes(2);
    expect(studioAiClient.generateBackgroundImage).toHaveBeenCalledTimes(2);
    expect(studioAiClient.generateConsistentCharacterImage).not.toHaveBeenCalled();
    const prompts = generateImage.mock.calls.map((call) =>
      String(typeof call[2] === "string" ? call[2] : call[1]),
    );
    expect(prompts[0]).toContain("품질 단계: 최종 작화");
    expect(prompts[0]).toContain("와이드 설정 숏");
    expect(prompts[1]).toContain("미디엄 퍼포먼스");
    expect(current.preview()?.items[0]?.imageCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ qualityProfile: "final", variationLabel: "와이드 설정 숏" }),
        expect.objectContaining({ qualityProfile: "final", variationLabel: "미디엄 퍼포먼스" }),
      ]),
    );
  });

  it("빈 컷 생성과 재시도는 완성 컷을 보존하고 컷별 인물·장소·소품과 연결된 이미지 참조를 함께 전달한다", async () => {
    const state = session("role");
    const original = structuredClone(state.preview()!.items[0]!);
    const continuity = { characterNames: ["연우"], location: "빈 극장", costumes: { 연우: "작업복" }, props: { 수첩: "연우 손에" } };
    state.context.setScenarioResult(previous => previous && {
      ...previous, items: [previous.items[0]!, { ...previous.items[1]!, continuity }],
    });
    generateImage.mockResolvedValue({ ok: true, data: { dataUrl: REPLACEMENT_IMAGE } });
    await state.generate();
    expect(state.preview()!.items[0]).toEqual(original);
    expect(state.preview()!.items[1]!.continuity).toEqual(continuity);
    expect(generateImage).toHaveBeenCalledTimes(1);
    const references = generateImage.mock.calls[0]![1];
    const prompt = String(generateImage.mock.calls[0]![2]);
    expect(references).toEqual(expect.arrayContaining([expect.objectContaining({ role: "style", dataUrl: "data:image/png;base64,style" })]));
    for (const anchor of ["연우", "빈 극장", "작업복", "수첩", "연우 손에"]) expect(prompt).toContain(anchor);
    await state.generate();
    expect(generateImage).toHaveBeenCalledTimes(1);
    await state.generate({ indexes: [1], variants: 2 });
    expect(generateImage).toHaveBeenCalledTimes(3);
    expect(state.preview()!.items[0]).toEqual(original);
    expect(state.preview()!.items[1]!.imageCandidates).toHaveLength(3);
  });

  it("rejects an oversized explicit batch before any provider call or paid operation starts", async () => {
    const current = session("background", false);
    const repeated = Array.from({ length: 7 }, (_, index) => ({
      ...current.preview()!.items[0]!,
      summary: `${index + 1}번 컷`,
      imagePrompt: `${index + 1}번 프롬프트`,
    }));
    const oversizedContext: StudioScenarioImageGenerationContext = {
      ...current.context,
      scenarioResult: { ...current.preview()!, items: repeated },
    };

    await createStudioScenarioImageGenerationExecutors(oversizedContext).executeGenerateScenarioImages({
      indexes: repeated.map((_, index) => index),
      variants: 4,
    });

    expect(generateImage).not.toHaveBeenCalled();
    expect(oversizedContext.setScenarioError).toHaveBeenCalledWith(expect.stringContaining("최대 24개"));
    expect(current.ledger().operations).toHaveLength(0);
  });

  it("keeps the reviewed result intact when an in-flight replacement is cancelled", async () => {
    const current = session();
    let resolve!: (result: StudioAiResult<{ dataUrl: string }>) => void;
    generateImage.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const running = current.regenerate();
    await vi.waitFor(() => expect(generateImage).toHaveBeenCalledOnce());
    current.controllerRef.current!.abort();
    resolve({ ok: false, code: "network_error", error: "요청이 취소됐어요." });
    await running;

    expect(current.preview()).toEqual(current.original);
    expect(current.ledger().operations[0]).toMatchObject({ status: "cancelled", error: { code: "USER_CANCELLED" } });
    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(current.controllerRef.current).toBeNull();
  });

  it("does not invent an image or provenance when the first generation fails", async () => {
    const current = session("background", false);
    generateImage.mockResolvedValueOnce({ ok: false, code: "http_error", error: "생성 실패" });
    await current.regenerate();

    expect(current.preview()?.items[0]?.imageDataUrl).toBeUndefined();
    expect(current.preview()?.items[0]?.imageProvenance).toBeUndefined();
    expect(current.preview()?.items[0]?.imageError).toBe("생성 실패");
    expect(current.ledger().operations[0]?.status).toBe("failed");
  });
});
