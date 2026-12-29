// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { deviceRead, layeredTestDatabase, resetLayeredStageTestStorageMocks } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitSession } from "@/domains/auth/public/session/auth-session-state";

import type { LayeredStageGenerationResponse, RegionGenerationRequest } from "@toonstudio/contracts/layered-stage-pipeline";
import { encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import type { layerFromGeneratedAsset } from "./layered-stage-image-assets";
import { saveStudioFalApiKey } from "../ai/studio-lora-fal";
import { creativeJobScope } from "./creative-tools/creative-job-manager";
import type { CreativeJobSummary } from "./creative-tools/creative-job-store";
import type { CreativeArtifact } from "./creative-tools/creative-provider-schema";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb } from "./layered-stage-storage-and-psd";
import { loadDocumentLayerRecipes, saveLayerComfyRecipe } from "./layered-stage-comfy-recipe-store";
import { StudioLayeredStageWorkbench, type LayeredStageWorkbenchActivity } from "./StudioLayeredStageWorkbench";
import { LAYERED_TEST_PNG, LAYERED_TEST_STATUS, layeredTestAsset, layeredTestResult } from "../../../../../../tests/fixtures/layered-stage";

const harness = vi.hoisted(() => ({
  actorId: "actor-a" as string | null,
  status: vi.fn(), region: vi.fn(), character: vi.fn(), job: vi.fn(),
  listDescriptions: vi.fn<(scope: string, guard: () => boolean) => Promise<CreativeJobSummary[]>>(),
  readDescription: vi.fn<(scope: string, id: string, guard: () => boolean) => Promise<CreativeArtifact[]>>(),
}));
vi.mock("./creative-tools/creative-job-store", () => ({
  createCreativeJobStore: () => ({ list: harness.listDescriptions, getArtifacts: harness.readDescription }),
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => harness.actorId }));
vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>(),
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("./layered-stage-api", () => ({ createLayeredStageApiClient: () => harness }));
vi.mock("./layered-stage-image-assets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./layered-stage-image-assets")>();
  return { ...actual,
    regionReference: () => ({ contentType: "image/png", base64: LAYERED_TEST_PNG }),
    assetReference: () => Promise.resolve({ contentType: "image/png", base64: LAYERED_TEST_PNG }),
    layerFromGeneratedAsset: async (input: Parameters<typeof layerFromGeneratedAsset>[0]) => ({
      kind: "raster", id: input.asset.id, parentId: null, name: input.asset.id, stage: input.asset.stage,
      visible: true, opacity: 1, blendMode: "normal", x: input.region.x, y: input.region.y,
      width: input.region.width, height: input.region.height,
      rgba: new Uint8Array(input.region.width * input.region.height * 4),
      sourceAssetId: input.asset.id, characterId: input.characterId, commercialRights: input.rights,
    }),
  };
});
const originalGetContext = HTMLCanvasElement.prototype.getContext;
/** 원고 메뉴를 열어 항목을 고른다. */
function pickArtworkMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "원고 더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

beforeEach(() => {
  harness.actorId = "actor-a";
  vi.resetAllMocks();
  resetLayeredStageTestStorageMocks();
  harness.status.mockResolvedValue(LAYERED_TEST_STATUS);
  harness.region.mockImplementation(async (body: RegionGenerationRequest) => layeredTestResult(body.requestId,
    body.targetStages.map((stage) => layeredTestAsset({ id: "generated-" + stage, stage }))));
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() }));
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({
    putImageData: vi.fn(), save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), strokeRect: vi.fn(),
  }) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: originalGetContext });
});
const generateButton = () => screen.getByRole("button", { name: /선화\+채색 동시/u });
function openGeneration() {
  const summary = screen.getByText("AI로 이어 그리기");
  if (!summary.closest("details")?.open) fireEvent.click(summary);
}
async function ready() {
  openGeneration();
  const button = generateButton();
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false), { timeout: 5_000 });
}
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, resolve: (value: T) => { if (!finish) throw new Error("pending fixture"); finish(value); } };
}

describe("레이어 작업대의 저장된 이미지 설명 인계", () => {
  const apiKey = "description-fixture-key";
  const description = "종이 질감의 골목과 붉은 우산";
  const date = "2026-01-01T00:00:00Z";
  const completed: CreativeJobSummary = {
    id: "saved-description", operation: "visual-prompt", state: "completed", prompt: "", createdAt: date, updatedAt: date, artifactCount: 1,
  };
  const artifact: CreativeArtifact = { kind: "text", name: "caption.txt", blob: new Blob([description], { type: "text/plain" }) };
  const prompt = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "바꾸고 싶은 모습" });
  const open = () => fireEvent.click(screen.getByRole("button", { name: "저장한 이미지 설명 불러오기" }));
  const choose = async () => fireEvent.change(await screen.findByLabelText("이 작품의 이미지 설명"), { target: { value: completed.id } });
  const add = () => screen.findByRole("button", { name: "지시문에 설명 추가" });
  function signIn(id: string) {
    emitSession({ user: { id, name: "이미지 설명 테스트", email: "description@example.test", role: "creator" } });
  }

  beforeEach(() => {
    signIn("actor-a");
    saveStudioFalApiKey(undefined, apiKey);
    harness.listDescriptions.mockResolvedValue([completed,
      { ...completed, id: "queued", state: "queued" },
      { ...completed, id: "different-tool", operation: "image-generate" },
    ]);
    harness.readDescription.mockResolvedValue([artifact]);
  });

  afterEach(() => {
    cleanup();
    saveStudioFalApiKey(undefined, "");
    emitSession(null);
  });

  it("고른 완료 설명만 현재 지시문에 한 번 추가하고 기존 생성 버튼을 눌렀을 때 전달한다", async () => {
    render(<StudioLayeredStageWorkbench projectId="artwork-a" />);
    await ready();
    expect(harness.listDescriptions).not.toHaveBeenCalled();
    open();
    const chooser = await screen.findByRole<HTMLSelectElement>("combobox", { name: "이 작품의 이미지 설명" });
    expect([...chooser.options].map(option => option.value)).toEqual(["", completed.id]);
    expect(harness.readDescription).not.toHaveBeenCalled();
    await choose();
    expect(await screen.findByText(description)).toBeTruthy();
    const button = await add();
    const current = "기존 인물과 구도를 유지";
    fireEvent.change(prompt(), { target: { value: current } });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(prompt().value).toBe(current + "\n\n" + description);
    expect(document.activeElement).toBe(prompt());
    const scope = creativeJobScope("actor-a", "artwork-a", apiKey);
    expect(harness.listDescriptions).toHaveBeenCalledExactlyOnceWith(scope, expect.any(Function));
    expect(harness.readDescription).toHaveBeenCalledExactlyOnceWith(scope, completed.id, expect.any(Function));
    expect(harness.region).not.toHaveBeenCalled();
    fireEvent.click(generateButton());
    await waitFor(() => expect(harness.region).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sceneInstruction: expect.stringContaining(current + "\n\n" + description + "\n조명·분위기: "),
    }), expect.anything()));
  });

  it("키 연결 없이 과거 기록을 읽지 않고 지시문 길이 제한도 유지한다", async () => {
    saveStudioFalApiKey(undefined, "");
    render(<StudioLayeredStageWorkbench />);
    await ready();
    open();
    await screen.findByText("설명을 저장할 때 사용한 Fal 연결이 필요해요.");
    expect(harness.listDescriptions).not.toHaveBeenCalled();
    act(() => { saveStudioFalApiKey(undefined, apiKey); });
    await choose();
    const full = "가".repeat(prompt().maxLength);
    fireEvent.change(prompt(), { target: { value: full } });
    fireEvent.click(await add());
    expect(await screen.findByText(/지시문이 1,400자를 넘어요/u)).toBeTruthy();
    expect(prompt().value).toBe(full);
    expect(harness.region).not.toHaveBeenCalled();
  });

  it.each(["원고", "계정", "키"] as const)("%s을 바꾼 뒤 늦게 읽은 설명을 버린다", async (scopeChange) => {
    const pending = deferred<CreativeArtifact[]>();
    harness.readDescription.mockReturnValueOnce(pending.promise);
    const view = render(<StudioLayeredStageWorkbench projectId="artwork-a" />);
    await ready();
    open();
    await choose();
    const guard = harness.readDescription.mock.calls[0]?.[2];
    expect(guard?.()).toBe(true);
    await act(async () => {
      if (scopeChange === "원고") view.rerender(<StudioLayeredStageWorkbench projectId="artwork-b" />);
      else if (scopeChange === "계정") {
        signIn("actor-b"); harness.actorId = "actor-b";
        view.rerender(<StudioLayeredStageWorkbench projectId="artwork-a" />);
      } else saveStudioFalApiKey(undefined, "another-fixture-key");
    });
    expect(guard?.()).toBe(false);
    await act(async () => pending.resolve([artifact]));
    expect(screen.queryByText(description)).toBeNull();
    expect(prompt().value).not.toContain(description);
    expect(harness.region).not.toHaveBeenCalled();
  });
});

describe("서버 생성과 원고 UI 연결", () => {
  const embeddedRecipe = {
    templateId: "controlnet-ipadapter-hybrid", seed: 17, checkpointName: "toon.safetensors",
    controlNetName: "lineart.safetensors", guideImageName: "guide.png", faceReferenceImageName: "face.png",
    wanUnetName: "", promptFingerprint: "cut-7", imageContentHash: "0123456789abcdef", capturedAtIso: "2026-12-09T02:30:00.000Z",
  } as const;

  it("전체 원고에만 포함된 레시피도 실제 선택 레이어 카드에서 열고 복원할 수 있다", async () => {
    await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(2, 2), layerRecipes: { "layer-sketch": embeddedRecipe } }, "actor-a");
    render(<StudioLayeredStageWorkbench />);
    const card = await screen.findByTestId("layered-active-comfy-recipe-card");
    expect(card.textContent).toContain("#17");
    expect(screen.getByTestId("layered-restore-comfy-recipe-btn").hasAttribute("disabled")).toBe(false);
    expect(await loadDocumentLayerRecipes("actor-a", "local-layered-document")).toEqual({});
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.layerRecipes).toEqual({ "layer-sketch": embeddedRecipe });
  });

  it("embedded와 별도 레시피가 충돌하면 경고하고 양쪽 저장 원본을 유지한다", async () => {
    const separateRecipe = { ...embeddedRecipe, seed: 18 };
    await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(2, 2), layerRecipes: { "layer-sketch": embeddedRecipe } }, "actor-a");
    await saveLayerComfyRecipe("actor-a", "local-layered-document", "layer-sketch", separateRecipe);
    render(<StudioLayeredStageWorkbench />);
    await screen.findByText(/같은 레이어에 서로 다른 레시피/u);
    expect(screen.getByTestId("layered-active-comfy-recipe-card").textContent).toContain("#17");
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.layerRecipes).toEqual({ "layer-sketch": embeddedRecipe });
    expect(await loadDocumentLayerRecipes("actor-a", "local-layered-document")).toEqual({ "layer-sketch": separateRecipe });
  });

  it("게스트는 수작업과 저장을 유지하며 생성 결과·요금·권한을 꾸미지 않는다", async () => {
    harness.actorId = null;
    render(<StudioLayeredStageWorkbench />);
    await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
    openGeneration();
    expect(generateButton().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    expect(harness.status).not.toHaveBeenCalled();
    expect(harness.region).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/생성 시점 플랜/u)).toBeNull();
    expect(screen.queryByText(/30크레딧/u)).toBeNull();
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
  });

  it("제공자가 준비되지 않으면 생성은 잠기며 레이어가 늘지 않는다", async () => {
    harness.status.mockResolvedValue({ ...LAYERED_TEST_STATUS, configured: false });
    render(<StudioLayeredStageWorkbench />);
    openGeneration();
    await screen.findAllByText(/생성 제공자가 준비되지 않았어요/u);
    fireEvent.click(generateButton());
    expect(screen.getByText("레이어 (4)")).toBeTruthy();
    expect(harness.region).not.toHaveBeenCalled();
  });

  it("부분 전달분을 보존하고 동일 요청 재시도는 완료 이미지를 중복하지 않는다", async () => {
    const onActivityChange = vi.fn<(activity: LayeredStageWorkbenchActivity) => void>();
    const line = layeredTestAsset({ id: "line", stage: "lineart" });
    const color = layeredTestAsset({ id: "color", stage: "coloring" });
    harness.region.mockImplementationOnce(async (body: RegionGenerationRequest) => layeredTestResult(body.requestId, [line], {
      status: "partial", failures: [{ stage: "coloring", code: "TEMPORARY", message: "채색 제공자 일시 실패", retryable: true }],
    })).mockImplementationOnce(async (body: RegionGenerationRequest) => layeredTestResult(body.requestId, [line, color]));
    render(<StudioLayeredStageWorkbench onActivityChange={onActivityChange} />);
    await ready();
    fireEvent.click(generateButton());
    await screen.findByText("레이어 (5)");
    expect(onActivityChange.mock.lastCall?.[0].operationError).toBe("채색 제공자 일시 실패");
    expect(onActivityChange.mock.calls.some(([activity]) => activity.processing)).toBe(true);
    const retry = screen.getByRole("button", { name: "같은 요청 확인·재시도" });
    fireEvent.click(retry);
    await screen.findByText("레이어 (6)");
    expect(onActivityChange.mock.lastCall?.[0].operationError).toBeNull();
    expect(onActivityChange.mock.lastCall?.[0].processing).toBe(false);
    expect(harness.region).toHaveBeenCalledTimes(2);
    expect(harness.region.mock.calls[1]?.[0]).toEqual(harness.region.mock.calls[0]?.[0]);
    expect(harness.region.mock.calls[0]?.[0]).not.toHaveProperty("planAtGeneration");
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    expect(screen.getAllByText(/0크레딧/u).length).toBeGreaterThan(0);
  });

  it("취소 후 늦게 온 이미지는 적용하지 않으며 같은 요청을 다시 확인할 수 있다", async () => {
    const pending = deferred<LayeredStageGenerationResponse>();
    harness.region.mockReturnValueOnce(pending.promise);
    render(<StudioLayeredStageWorkbench />);
    await ready();
    fireEvent.click(generateButton());
    await screen.findByRole("button", { name: "생성 요청 중단" });
    expect(screen.getByRole("button", { name: "그림 불러오기" }).hasAttribute("disabled")).toBe(true);
    const body: RegionGenerationRequest = harness.region.mock.calls[0]?.[0];
    const signal: AbortSignal = harness.region.mock.calls[0]?.[1];
    fireEvent.click(screen.getByRole("button", { name: "생성 요청 중단" }));
    expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(layeredTestResult(body.requestId)));
    expect(screen.getByText("레이어 (4)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "같은 요청 확인·재시도" })).toBeTruthy();
  });

  it("계정 전환은 진행 중 요청을 중단하고 다른 계정 원고를 별도로 복원한다", async () => {
    const pending = deferred<LayeredStageGenerationResponse>();
    harness.region.mockReturnValueOnce(pending.promise);
    const view = render(<StudioLayeredStageWorkbench />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
    fireEvent.click(generateButton());
    await screen.findByRole("button", { name: "생성 요청 중단" });
    const signal: AbortSignal = harness.region.mock.calls[0]?.[1];
    harness.actorId = "actor-b";
    view.rerender(<StudioLayeredStageWorkbench />);
    await ready();
    expect(signal.aborted).toBe(true);
    expect(screen.getByText("레이어 (4)")).toBeTruthy();
    await act(async () => pending.resolve(layeredTestResult("late-old-account")));
    expect(screen.getByText("레이어 (4)")).toBeTruthy();
    harness.actorId = "actor-a";
    view.rerender(<StudioLayeredStageWorkbench />);
    await ready();
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
  });

  it("캐릭터 시트는 실제 전달된 구도만 표시하고 누락된 다섯 이미지는 미전달로 남긴다", async () => {
    harness.character.mockImplementation(async (body: { requestId: string }) => layeredTestResult(body.requestId, [
      layeredTestAsset({ id: "character-front-color", stage: "coloring", view: "front", modality: "color" }),
    ], { status: "partial", failures: [{ stage: "lineart", view: "side", modality: "lineart",
      code: "PROVIDER_UNAVAILABLE", message: "나머지 구도 생성 실패", retryable: false }] }));
    render(<StudioLayeredStageWorkbench />);
    await ready();
    fireEvent.click(screen.getByText("새 캐릭터"));
    fireEvent.change(screen.getByLabelText("새 캐릭터 이름"), { target: { value: "엘리아" } });
    fireEvent.change(screen.getByLabelText("새 캐릭터 외형과 성격 설명"), { target: { value: "금빛 머리와 기사단 예복" } });
    fireEvent.click(screen.getByRole("button", { name: "3구도 시트 생성" }));
    await screen.findByText("엘리아 · 1/6 이미지 전달");
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByAltText("엘리아 정면 채색").getAttribute("src")).toBe("data:image/png;base64," + LAYERED_TEST_PNG);
    expect(screen.getAllByText("미전달")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "같은 요청 확인·재시도" })).toBeNull();
  });
});


it("같은 크기 PSD로 원고를 교체하면 이전 생성 요청과 재시도 결과를 분리한다", async () => {
  const onActivityChange = vi.fn<(activity: LayeredStageWorkbenchActivity) => void>();
  const line = layeredTestAsset({ id: "old-document-line", stage: "lineart" });
  const color = layeredTestAsset({ id: "old-document-color", stage: "coloring" });
  harness.region.mockImplementationOnce(async (body: RegionGenerationRequest) => layeredTestResult(body.requestId, [line], {
    status: "partial", failures: [{ stage: "coloring", code: "TEMPORARY", message: "채색 생성 재시도 가능", retryable: true }],
  })).mockImplementationOnce(async (body: RegionGenerationRequest) => layeredTestResult(body.requestId, [line, color]));
  render(<StudioLayeredStageWorkbench onActivityChange={onActivityChange} />);
  await ready();
  fireEvent.click(generateButton());
  await screen.findByText("레이어 (5)");
  expect(screen.getByRole("button", { name: "같은 요청 확인·재시도" })).toBeTruthy();
  const previousIdentity = onActivityChange.mock.lastCall?.[0].documentIdentity;
  expect(onActivityChange.mock.lastCall?.[0].operationError).toBe("채색 생성 재시도 가능");

  const bytes = encodeLayeredPsdOrPsb({
    format: "psd", canvasWidth: 512, canvasHeight: 512,
    layers: [{
      kind: "raster", id: "replacement", name: "다른 원고", visible: true, opacity: 1,
      blendMode: "normal", x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([0, 0, 255, 255]),
    }],
  });
  const file = new File([new Uint8Array(bytes)], "other-document.psd", { type: "application/octet-stream" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.slice().buffer });
  const input = document.querySelector("input[type=file]");
  if (!input) throw new Error("원고 파일 선택 요소가 없어요.");
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText("레이어 (1)");
  const currentIdentity = onActivityChange.mock.lastCall?.[0].documentIdentity;
  expect(currentIdentity).toBeTruthy();
  expect(currentIdentity).not.toBe(previousIdentity);
  expect(onActivityChange.mock.calls.filter(([activity]) => activity.documentIdentity === currentIdentity)
    .every(([activity]) => activity.operationError === null)).toBe(true);

  expect(screen.queryByRole("button", { name: "같은 요청 확인·재시도" })).toBeNull();
  expect(screen.queryByText("old-document-line")).toBeNull();
  expect(screen.queryByText("old-document-color")).toBeNull();
  expect(screen.getByText("다른 원고")).toBeTruthy();
  expect(harness.region).toHaveBeenCalledTimes(1);
});


it("캐릭터 native decode 실패는 등록하지 않고 같은 전달 바이트를 서버 재호출 없이 다시 적용한다", async () => {
  const close = vi.fn();
  const decode = vi.fn().mockRejectedValueOnce(new Error("이미지 디코딩 일시 실패"))
    .mockResolvedValue({ width: 2, height: 2, close });
  vi.stubGlobal("createImageBitmap", decode);
  harness.character.mockImplementation(async (body: { requestId: string }) => layeredTestResult(body.requestId, [
    layeredTestAsset({ id: "front-only", view: "front", modality: "color", stage: "coloring" }),
  ]));
  render(<StudioLayeredStageWorkbench />);
  await ready();
  fireEvent.click(screen.getByText("새 캐릭터"));
  fireEvent.change(screen.getByLabelText("새 캐릭터 이름"), { target: { value: "새 인물" } });
  fireEvent.change(screen.getByLabelText("새 캐릭터 외형과 성격 설명"), { target: { value: "검은 외투" } });
  fireEvent.click(screen.getByRole("button", { name: "3구도 시트 생성" }));
  await screen.findByText("이미지 디코딩 일시 실패");
  expect(screen.queryAllByRole("img")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "전달 결과 원고 적용 재시도" }));
  await screen.findByText("새 인물 · 1/6 이미지 전달");
  expect(harness.character).toHaveBeenCalledTimes(1);
  expect(decode).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledTimes(1);
});

it("같은 크기 PSD 가져오기를 되돌리면 그 원고에서 시작한 생성 재시도를 버린다", async () => {
  const pending = deferred<LayeredStageGenerationResponse>();
  harness.region.mockReturnValueOnce(pending.promise);
  const view = render(<StudioLayeredStageWorkbench />);
  await ready();
  const psd = encodeLayeredPsdOrPsb({ canvasWidth: 512, canvasHeight: 512, layers: [
    { kind: "raster", id: "new-art", name: "가져온 원고", x: 0, y: 0, width: 1, height: 1,
      visible: true, opacity: 1, rgba: Uint8Array.from([255, 0, 0, 255]) },
  ] });
  const file = new File([new Uint8Array(psd)], "새-원고.psd", { type: "application/octet-stream" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => psd.buffer.slice(psd.byteOffset, psd.byteOffset + psd.byteLength) });
  const chooser = view.container.querySelector('input[type="file"]');
  if (!(chooser instanceof HTMLInputElement)) throw new Error("가져오기 입력 없음");
  const openFile = vi.spyOn(chooser, "click");
  fireEvent.click(screen.getByRole("button", { name: "그림 불러오기" }));
  expect(openFile).toHaveBeenCalledTimes(1);
  fireEvent.change(chooser, { target: { files: [file] } });
  await screen.findByText("레이어 (1)");
  await ready();
  fireEvent.click(generateButton());
  await screen.findByRole("button", { name: "생성 요청 중단" });
  fireEvent.click(screen.getByRole("button", { name: "생성 요청 중단" }));
  expect(screen.getByRole("button", { name: "같은 요청 확인·재시도" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
  await screen.findByText("레이어 (4)");
  await waitFor(() => expect(screen.queryByRole("button", { name: "같은 요청 확인·재시도" })).toBeNull());
  await act(async () => pending.resolve(layeredTestResult("old-import-job")));
  expect(screen.getByText("레이어 (4)")).toBeTruthy();
  expect(harness.region).toHaveBeenCalledTimes(1);
});

it("첫 저장소 읽기를 복구해 다른 원고로 돌아가면 임시 원고 생성의 재시도를 버린다", async () => {
  const onActivityChange = vi.fn<(activity: LayeredStageWorkbenchActivity) => void>();
  const stored = createInitialWorkbenchState(512, 512);
  await saveWorkbenchToLocalDb({ ...stored, layers: stored.layers.slice(0, 1), activeLayerId: "layer-lineart", activeStage: "lineart" }, "actor-a");
  let failDocumentRead = true;
  deviceRead.mockImplementation(async (namespace, key) => {
    if (namespace === LAYERED_WORKBENCH_NAMESPACE && failDocumentRead) {
      failDocumentRead = false;
      throw new Error("첫 읽기 실패");
    }
    return layeredTestDatabase().kvGet(namespace, key);
  });
  const pending = deferred<LayeredStageGenerationResponse>();
  harness.region.mockReturnValueOnce(pending.promise);
  render(<StudioLayeredStageWorkbench onActivityChange={onActivityChange} />);
  await screen.findByText("첫 읽기 실패");
  expect(onActivityChange.mock.lastCall?.[0].storageError).toBe("첫 읽기 실패");
  const previousIdentity = onActivityChange.mock.lastCall?.[0].documentIdentity;
  await ready();
  fireEvent.click(generateButton());
  await screen.findByRole("button", { name: "생성 요청 중단" });
  fireEvent.click(screen.getByRole("button", { name: "생성 요청 중단" }));
  fireEvent.click(screen.getByRole("button", { name: "저장소 다시 확인" }));
  await screen.findByText("레이어 (1)");
  expect(onActivityChange.mock.lastCall?.[0]).toMatchObject({ storageError: null, operationError: null, processing: false, saving: false });
  expect(onActivityChange.mock.lastCall?.[0].documentIdentity).not.toBe(previousIdentity);
  await waitFor(() => expect(screen.queryByRole("button", { name: "같은 요청 확인·재시도" })).toBeNull());
  await act(async () => pending.resolve(layeredTestResult("old-temporary-job")));
  expect(screen.getByText("레이어 (1)")).toBeTruthy();
  expect(harness.region).toHaveBeenCalledTimes(1);
});

it("게스트의 작화 결과는 적용한 뒤에만 원고 저장소에 새 레이어로 남는다", async () => {
  harness.actorId = null;
  const bridge = await import("../illustration/illustration-workbench-bridge");
  const operations = await import("../illustration/illustration-local-operations");
  const artwork = createInitialWorkbenchState(4, 4);
  await saveWorkbenchToLocalDb(artwork, null);
  const png = "data:image/png;base64," + LAYERED_TEST_PNG;
  vi.spyOn(bridge, "captureIllustrationSource").mockReturnValue({ dataUrl: png, width: 4, height: 4 });
  vi.spyOn(operations, "runLocalIllustrationOperation").mockResolvedValue({
    model: "tonal separation", layers: [], previewDataUrl: png,
  });
  const output = { ...artwork.layers[0], id: "applied-illustration", name: "작화 결과" };
  vi.spyOn(bridge, "prepareIllustrationLayers").mockResolvedValue([output]);
  render(<StudioLayeredStageWorkbench />);
  await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
  pickArtworkMenu("기기에서 작화");
  fireEvent.click(await screen.findByRole("button", { name: "결과 미리보기" }));
  const apply = await screen.findByRole("button", { name: "원고에 새 레이어로 적용" });
  expect((await loadWorkbenchFromLocalDb(null))?.layers).toHaveLength(4);
  fireEvent.click(apply);
  await screen.findByText("레이어 (5)");
  await waitFor(async () => expect((await loadWorkbenchFromLocalDb(null))?.activeLayerId).toBe(output.id));
  expect(harness.region).not.toHaveBeenCalled();
  expect(harness.status).not.toHaveBeenCalled();
});

it("작화 처리 중 원고를 편집하면 늦게 끝난 결과를 적용할 수 없다", async () => {
  harness.actorId = null;
  const bridge = await import("../illustration/illustration-workbench-bridge");
  const operations = await import("../illustration/illustration-local-operations");
  const pending = deferred<Awaited<ReturnType<typeof operations.runLocalIllustrationOperation>>>();
  const png = "data:image/png;base64," + LAYERED_TEST_PNG;
  vi.spyOn(bridge, "captureIllustrationSource").mockReturnValue({ dataUrl: png, width: 2, height: 2 });
  const run = vi.spyOn(operations, "runLocalIllustrationOperation").mockReturnValue(pending.promise);
  render(<StudioLayeredStageWorkbench />);
  const add = screen.getByRole("button", { name: "새 레이어" });
  await waitFor(() => expect(add.hasAttribute("disabled")).toBe(false));
  pickArtworkMenu("기기에서 작화");
  fireEvent.click(await screen.findByRole("button", { name: "결과 미리보기" }));
  expect(run).toHaveBeenCalledOnce();
  fireEvent.click(add);
  expect(run.mock.calls[0][0].signal?.aborted).toBe(true);
  await act(async () => pending.resolve({ layers: [], model: "tonal separation", previewDataUrl: png }));
  expect(screen.queryByRole("button", { name: "원고에 새 레이어로 적용" })).toBeNull();
});

it("작화 적용 도중 로그인하면 늦게 디코딩한 레이어를 두 계정 어디에도 저장하지 않는다", async () => {
  harness.actorId = null;
  const bridge = await import("../illustration/illustration-workbench-bridge");
  const operations = await import("../illustration/illustration-local-operations");
  const artwork = createInitialWorkbenchState(4, 4);
  const account = "illustration-other-actor";
  await saveWorkbenchToLocalDb(artwork, null);
  await saveWorkbenchToLocalDb(artwork, account);
  const png = "data:image/png;base64," + LAYERED_TEST_PNG;
  vi.spyOn(bridge, "captureIllustrationSource").mockReturnValue({ dataUrl: png, width: 4, height: 4 });
  vi.spyOn(operations, "runLocalIllustrationOperation").mockResolvedValue({ layers: [], model: "tonal separation", previewDataUrl: png });
  const pending = deferred<Awaited<ReturnType<typeof bridge.prepareIllustrationLayers>>>();
  const prepare = vi.spyOn(bridge, "prepareIllustrationLayers").mockReturnValue(pending.promise);
  const view = render(<StudioLayeredStageWorkbench />);
  await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
  pickArtworkMenu("기기에서 작화");
  fireEvent.click(await screen.findByRole("button", { name: "결과 미리보기" }));
  fireEvent.click(await screen.findByRole("button", { name: "원고에 새 레이어로 적용" }));
  expect(prepare).toHaveBeenCalledOnce();
  try {
    act(() => {
      emitSession({ user: { id: account, email: "illustration@example.test", name: "작화 작가", role: "creator" } });
      harness.actorId = account;
      view.rerender(<StudioLayeredStageWorkbench />);
    });
    expect(prepare.mock.calls[0][4]?.aborted).toBe(true);
    await act(async () => pending.resolve([{ ...artwork.layers[0], id: "late-illustration-result" }]));
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
    expect((await loadWorkbenchFromLocalDb(null))?.layers).toHaveLength(4);
    expect((await loadWorkbenchFromLocalDb(account))?.layers).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "원고에 새 레이어로 적용" })).toBeNull();
  } finally {
    view.unmount();
    emitSession(null);
  }
});

it("빈 document 쿼리는 기본 원고를 복원하고 정상 컷 식별자는 독립적으로 저장한다", async () => {
  const stored = createInitialWorkbenchState(2, 2);
  const documentId = `easy-comic-cut-${crypto.randomUUID()}`;
  await saveWorkbenchToLocalDb({ ...stored, layers: stored.layers.filter((layer) => layer.id === stored.activeLayerId) }, "actor-a");
  await saveWorkbenchToLocalDb({ ...stored, documentId, layers: stored.layers.slice(0, 2) }, "actor-a");
  const renderDocument = (id: string) => render(
    <MemoryRouter initialEntries={[`/studio/generate?document=${id}`]}>
      <StudioLayeredStageWorkbench />
    </MemoryRouter>,
  );

  const defaultView = renderDocument("");
  await screen.findByText("레이어 (1)");
  await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
  defaultView.unmount();

  const panelView = renderDocument(documentId);
  await screen.findByText("레이어 (2)");
  await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
  await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
  expect((await loadWorkbenchFromLocalDb("actor-a", documentId))?.layers).toHaveLength(3);
  expect((await loadWorkbenchFromLocalDb("actor-a"))?.layers).toHaveLength(1);
  expect(await loadWorkbenchFromLocalDb("actor-a", "")).toBeNull();
  panelView.unmount();
});
