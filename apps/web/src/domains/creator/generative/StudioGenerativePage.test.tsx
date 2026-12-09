// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioGenerativePage } from "./StudioGenerativePage";
import { LAYERED_TEST_PNG, LAYERED_TEST_STATUS, layeredTestResult } from "../../../../../../tests/fixtures/layered-stage";
import { deviceCompareAndSet, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { loadWorkbenchFromLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";

import type { PropsWithChildren } from "react";
import type { LayeredStageGenerationResponse } from "@toonstudio/contracts/layered-stage-pipeline";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  create: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  image: vi.fn(),
  actorId: null as string | null,
  layerStatus: vi.fn(),
  layerRegion: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => mocks.actorId }));
vi.mock("./layered-stage-api", () => ({ createLayeredStageApiClient: () => ({ status: mocks.layerStatus, region: mocks.layerRegion }) }));
vi.mock("./layered-stage-image-assets", async (importOriginal) => ({
  ...await importOriginal<typeof import("./layered-stage-image-assets")>(),
  regionReference: () => ({ contentType: "image/png", base64: LAYERED_TEST_PNG }),
}));

vi.mock("./media-inference-client", () => ({
  inferenceStatus: mocks.status,
  createInferenceJob: mocks.create,
  getInferenceJob: mocks.get,
  listInferenceJobs: mocks.list,
  cancelInferenceJob: vi.fn(),
  inferenceArtifact: vi.fn(),
  isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state),
}));

vi.mock("../spatial-reader/spatial-book", () => ({
  localSpatialImage: mocks.image,
}));

vi.mock("./GlbCapture", () => ({
  GlbCapture: ({ onCapture }: { onCapture: (source: string) => void }) => (
    <button type="button" onClick={() => onCapture("data:image/png;base64,R0xC")}>GLB 구도 테스트 캡처</button>
  ),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function renderPage(workspace: "media" | "layers" = "media") {
  const result = render(
    <MemoryRouter initialEntries={["/studio/generate"]}>
      <StudioGenerativePage />
    </MemoryRouter>,
  );
  if (workspace === "media") fireEvent.click(screen.getByRole("tab", { name: "이미지로 만들기" }));
  return result;
}

const queuedVideo = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "image-to-video",
  state: "queued",
  error: null,
  createdAt: "2026-09-30T00:00:00.000Z",
  updatedAt: "2026-09-30T00:00:00.000Z",
  artifacts: [],
};

const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.actorId = null;
  mocks.image.mockResolvedValue("data:image/png;base64,AAAA");
  mocks.layerStatus.mockResolvedValue(LAYERED_TEST_STATUS);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({ putImageData: vi.fn() }) });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: originalGetContext });
});

describe("StudioGenerativePage", () => {
  it("다른 탭에서도 원고 저장 실패를 알리고 복귀·재시도 성공 후 경고를 지운다", async () => {
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    renderPage("layers");
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
    const key = workbenchStorageKey(null);
    const savedBefore = await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key);
    expect(savedBefore).not.toBeNull();
    const initialWrites = deviceCompareAndSet.mock.calls.length;
    const failedCommit = Promise.withResolvers<boolean>();
    deviceCompareAndSet.mockImplementationOnce(() => failedCommit.promise);
    fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
    fireEvent.click(screen.getByRole("tab", { name: "이미지로 만들기" }));
    expect(screen.getByTestId("layered-workspace-activity").getAttribute("role")).toBe("status");
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("레이어 원고 저장 중")).toBeTruthy();
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledTimes(initialWrites + 1));
    expect(await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key)).toBe(savedBefore);
    await act(async () => failedCommit.reject(new Error("테스트 저장 공간 부족")));
    await waitFor(() => expect(screen.getByTestId("layered-workspace-activity").getAttribute("role")).toBe("alert"));
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("테스트 저장 공간 부족")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "레이어 작화 보기" }));
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "레이어 작화" }));
    expect(screen.queryByTestId("layered-workspace-activity")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("테스트 저장 공간 부족");
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    expect((await loadWorkbenchFromLocalDb(null))?.layers).toHaveLength(4);
    const retryCommit = Promise.withResolvers<void>();
    deviceCompareAndSet.mockImplementationOnce(async (namespace, recordKey, expected, next) => {
      await retryCommit.promise;
      return layeredTestDatabase().kvCompareAndSet(namespace, recordKey, expected, next);
    });
    fireEvent.click(screen.getByRole("button", { name: "저장소 다시 확인" }));
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledTimes(initialWrites + 2));
    expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).not.toContain("자동 저장됨");
    expect(await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key)).toBe(savedBefore);
    await act(async () => retryCommit.resolve());
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
    expect((await loadWorkbenchFromLocalDb(null))?.layers).toHaveLength(5);
    fireEvent.click(screen.getByRole("tab", { name: "이미지로 만들기" }));
    expect(screen.queryByTestId("layered-workspace-activity")).toBeNull();
    expect(mocks.layerRegion).not.toHaveBeenCalled();
  });

  it("레이어 생성 중 탭을 바꿔도 진행·실패를 보이며 요청을 중복 실행하지 않는다", async () => {
    mocks.actorId = "actor-a";
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    const pending = Promise.withResolvers<LayeredStageGenerationResponse>();
    mocks.layerRegion.mockReturnValueOnce(pending.promise);
    renderPage("layers");
    fireEvent.click(screen.getByText("AI로 이어 그리기"));
    const generate = screen.getByRole("button", { name: /선화\+채색 동시/u });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.click(generate);
    await screen.findByRole("button", { name: "생성 요청 중단" });
    fireEvent.click(screen.getByRole("tab", { name: "이미지로 만들기" }));
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("레이어 작화 작업 처리 중")).toBeTruthy();
    await act(async () => pending.resolve(layeredTestResult("failed-hidden-layer-job", [], {
      status: "failed", failures: [{ stage: "coloring", code: "TEMPORARY", message: "레이어 생성 제공자 일시 실패", retryable: true }],
    })));
    expect(screen.getByTestId("layered-workspace-activity").getAttribute("role")).toBe("alert");
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("레이어 생성 제공자 일시 실패")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "레이어 작화 보기" }));
    expect(screen.queryByTestId("layered-workspace-activity")).toBeNull();
    expect(screen.getByRole("button", { name: "같은 요청 확인·재시도" })).toBeTruthy();
    expect(mocks.layerRegion).toHaveBeenCalledOnce();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("starts with one workspace and switches by keyboard without resetting an edited prompt", async () => {
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    renderPage("layers");
    const layers = screen.getByRole("tab", { name: "레이어 작화" });
    const media = screen.getByRole("tab", { name: "이미지로 만들기" });
    expect(layers.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("form", { name: "입력 준비" })).toBeNull();
    layers.focus();
    fireEvent.keyDown(layers, { key: "End" });
    expect(document.activeElement).toBe(media);
    expect(media.getAttribute("aria-selected")).toBe("true");
    await screen.findByRole("heading", { name: /추론 서버 준비됨/u });
    const prompt = screen.getByRole("textbox", { name: "연출·표현 설명" });
    fireEvent.change(prompt, { target: { value: "밤하늘을 향해 천천히 움직이는 카메라" } });
    fireEvent.keyDown(media, { key: "Home" });
    expect(document.activeElement).toBe(layers);
    fireEvent.click(media);
    expect(screen.getByRole("textbox", { name: "연출·표현 설명" })).toBe(prompt);
    expect((prompt as HTMLTextAreaElement).value).toBe("밤하늘을 향해 천천히 움직이는 카메라");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("explains an offline server, blocks generation and offers real alternatives", async () => {
    mocks.status.mockRejectedValue(new Error("추론 서버 점검 중"));
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "그림에서 영상까지" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "추론 서버에 연결하지 못했어요." })).toBeTruthy();
    expect(screen.getByText("추론 서버 점검 중")).toBeTruthy();
    expect(screen.queryByTestId("layered-workspace-activity")).toBeNull();
    expect(screen.getByRole("button", { name: /생성 시작/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("link", { name: /내 AI 런타임에서 같은 변환 실행/u }).getAttribute("href")).toBe("/studio/ai-lab#ai-runtime");
    expect(screen.getByRole("link", { name: /모션 웹툰으로 직접 연출/u }).getAttribute("href")).toBe("/studio/motion-webtoon");

    const modes = screen.getByRole("group", { name: "변환 방식" });
    fireEvent.click(within(modes).getByRole("button", { name: /2D → 3D 모델/u }));
    expect(within(modes).getByRole("button", { name: /2D → 3D 모델/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /3D 캐릭터 작업실에서 직접 만들기/u }).getAttribute("href")).toBe("/studio/assets/characters/new");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("submits a ready mode once an image is prepared and tracks the job steps", async () => {
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.create.mockResolvedValue(queuedVideo);
    renderPage();

    expect(await screen.findByRole("heading", { name: /추론 서버 준비됨/u })).toBeTruthy();
    const generate = screen.getByRole("button", { name: /생성 시작/u });
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("입력 이미지를 넣으면 생성 버튼이 켜져요.")).toBeTruthy();

    const file = new File(["png"], "panel.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("만화 컷 · 구도 이미지 선택"), { target: { files: [file] } });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.click(generate);

    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const [input, key] = mocks.create.mock.calls[0] as [{ kind: string; image: string }, string];
    expect(input.kind).toBe("image-to-video");
    expect(input.image).toBe("data:image/png;base64,AAAA");
    expect(key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await screen.findByText("GPU 작업 대기")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "생성 진행 단계" });
    expect(within(steps).getAllByRole("listitem")[1]?.getAttribute("aria-current")).toBe("step");
    fireEvent.click(screen.getByRole("tab", { name: "레이어 작화" }));
    expect(screen.queryByRole("list", { name: "생성 진행 단계" })).toBeNull();
    expect(screen.getByRole("button", { name: "생성 작업 보기" }).closest('[role="status"]')?.textContent).toContain("GPU 작업 대기");
    fireEvent.click(screen.getByRole("button", { name: "생성 작업 보기" }));
    expect(screen.getByRole("list", { name: "생성 진행 단계" })).toBe(steps);
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it("새 파일을 읽을 때 이전 입력 전송을 막고 마지막으로 확인한 파일만 제출한다", async () => {
    const older = Promise.withResolvers<string>();
    const current = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.create.mockResolvedValue(queuedVideo);
    mocks.image.mockResolvedValueOnce("data:image/png;base64,AAAA")
      .mockReturnValueOnce(older.promise).mockReturnValueOnce(current.promise);
    renderPage();

    await screen.findByRole("heading", { name: /추론 서버 준비됨/u });
    const form = screen.getByRole("form", { name: "입력 준비" });
    const generate = screen.getByRole("button", { name: /생성 시작/u });
    const input = screen.getByLabelText("만화 컷 · 구도 이미지 선택");
    const choose = (name: string) => fireEvent.change(input, { target: { files: [new File([name], name, { type: "image/png" })] } });
    choose("original.png");
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));

    choose("older.png");
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("새 입력 이미지를 확인하는 중이에요.")).toBeTruthy();
    fireEvent.submit(form);
    expect(mocks.create).not.toHaveBeenCalled();

    act(() => {
      choose("current.png");
      fireEvent.submit(form);
    });
    await act(async () => older.resolve("data:image/png;base64,BBBB"));
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,AAAA");
    fireEvent.submit(form);
    expect(mocks.create).not.toHaveBeenCalled();

    await act(async () => current.resolve("data:image/png;base64,CCCC"));
    expect(generate.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,CCCC");
    fireEvent.click(generate);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ kind: "image-to-video", image: "data:image/png;base64,CCCC" });
  });

  it("대체 파일 확인에 실패하면 이전에 확인한 미리보기와 수동 제출 경로를 유지한다", async () => {
    const replacement = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.image.mockResolvedValueOnce("data:image/png;base64,AAAA").mockReturnValueOnce(replacement.promise);
    renderPage();

    const input = screen.getByLabelText("만화 컷 · 구도 이미지 선택");
    const generate = screen.getByRole("button", { name: /생성 시작/u });
    fireEvent.change(input, { target: { files: [new File(["png"], "original.png", { type: "image/png" })] } });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.change(input, { target: { files: [new File(["invalid"], "broken.png", { type: "image/png" })] } });
    expect(generate.hasAttribute("disabled")).toBe(true);
    await act(async () => replacement.reject(new Error("이미지를 읽을 수 없어요.")));

    expect(screen.getAllByRole("alert").filter((alert) => alert.textContent?.includes("이미지를 읽을 수 없어요."))).toHaveLength(1);
    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(generate.hasAttribute("disabled")).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("새 3D 구도 캡처로 바꾸면 늦게 읽힌 사진을 무시한다", async () => {
    const pending = Promise.withResolvers<string>();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "render-to-2d", ready: true, missing: [] }] });
    mocks.image.mockReturnValueOnce(pending.promise);
    renderPage();

    const modes = screen.getByRole("group", { name: "변환 방식" });
    fireEvent.click(within(modes).getByRole("button", { name: /3D.*2D/u }));
    fireEvent.change(screen.getByLabelText("3D 캐릭터 GLB 선택"), {
      target: { files: [new File(["glb"], "pose.glb", { type: "model/gltf-binary" })] },
    });
    fireEvent.change(screen.getByLabelText("또는 3D 캡처 PNG 선택"), {
      target: { files: [new File(["png"], "still.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "GLB 구도 테스트 캡처" }));
    await act(async () => pending.resolve("data:image/png;base64,UE5H"));

    expect(screen.getByRole("img", { name: "변환 입력 미리보기" }).getAttribute("src")).toBe("data:image/png;base64,R0xC");
    const generate = screen.getByRole("button", { name: /생성 시작/u });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
