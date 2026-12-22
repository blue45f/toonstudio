// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useEffect, useState } from "react";
import { Link, MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioGenerativePage } from "./StudioGenerativePage";
import { LAYERED_TEST_PNG, LAYERED_TEST_STATUS, layeredTestResult } from "../../../../../../tests/fixtures/layered-stage";
import { deviceCompareAndSet, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";

import type { PropsWithChildren } from "react";
import type { LayeredStageGenerationResponse } from "@toonstudio/contracts/layered-stage-pipeline";
import type { CreativeScope } from "./creative-workspace/creative-workspace-model";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  create: vi.fn(),
  get: vi.fn(),
  list: vi.fn(),
  image: vi.fn(),
  actorId: null as string | null,
  layerStatus: vi.fn(),
  layerRegion: vi.fn(),
  creativeScope: vi.fn<(scope: CreativeScope) => void>(),
  creativeMount: vi.fn(),
  creativeUnmount: vi.fn(),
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

vi.mock("./creative-workspace/StudioCreativeWorkspace", () => ({ StudioCreativeWorkspace: MockCreativeWorkspace }));

function MockCreativeWorkspace({ scope }: { scope: CreativeScope }) {
  const [prompt, setPrompt] = useState("");
  mocks.creativeScope(scope);
  useEffect(() => {
    mocks.creativeMount();
    return () => { mocks.creativeUnmount(); };
  }, []);
  return <section data-testid="creative-boundary">
    <label>창작 이미지 설명<input value={prompt} onChange={(event) => setPrompt(event.target.value)} /></label>
    <output data-testid="creative-scope">{JSON.stringify(scope)}</output>
  </section>;
}

function NavigationProbe() {
  const location = useLocation(); const navigate = useNavigate();
  return <nav aria-label="테스트 주소 탐색">
    <Link to="/studio/generate?view=creative&projectId=project-a&aspect=portrait">주소로 창작 열기</Link>
    <Link to="/studio/generate?view=layers&projectId=project-a&aspect=portrait">주소로 레이어 열기</Link>
    <Link to="/studio/generate?view=media#creative-video-editor">영상 편집기 주소</Link>
    <Link to="/studio/generate?view=creative&projectId=project-b">다음 프로젝트 열기</Link>
    <button type="button" onClick={() => navigate(-1)}>이전 주소</button>
    <output data-testid="page-location">{location.pathname + location.search}</output>
  </nav>;
}
function PageHost({ initialEntry }: { initialEntry: string }) {
  return <MemoryRouter initialEntries={[initialEntry]}><NavigationProbe /><StudioGenerativePage /></MemoryRouter>;
}
function renderRoutedPage(initialEntry: string) {
  const result = render(<PageHost initialEntry={initialEntry} />);
  return { ...result, refresh: () => result.rerender(<PageHost initialEntry={initialEntry} />) };
}
/** 머리의 이름표를 열어 만들기 방식을 바꾼다. */
function switchWorkspace(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /, 만들기 방식$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}
function currentWorkspace() {
  return screen.getByRole("button", { name: /, 만들기 방식$/u }).textContent;
}
function workspaceNames() {
  fireEvent.keyDown(screen.getByRole("button", { name: /, 만들기 방식$/u }), { key: "Enter" });
  const names = screen.getAllByRole("menuitemcheckbox").map((item) => item.textContent);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return names;
}
function renderPage(workspace: "media" | "layers" = "media") {
  const result = renderRoutedPage("/studio/generate");
  if (workspace === "media") switchWorkspace("이미지로 만들기");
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
  it("생성 화면에서 현재 입력의 공개 확인이 있어야 무료 풀을 열고 입력·계정 변경 시 즉시 잠근다", async () => {
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    const page = renderRoutedPage("/studio/generate?view=media&manuscriptVisibility=published");
    const panel = page.container.querySelector("[data-generative-cloud-priority]");
    const tier = () => panel?.getAttribute("data-generative-cloud-priority");
    expect(tier()).toBe("local-gpu");
    expect(panel?.querySelector('a[href^="https:"]')).toBeNull();
    const confirmation = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /이미 공개/u });
    fireEvent.click(confirmation());
    expect(tier()).toBe("cloud-free-credit");
    expect(panel?.querySelector('a[href^="https:"]')).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Google Flow의 데이터 처리 조건/u }));
    expect(screen.getByRole("link", { name: /flow.google.com 열기/u })).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "연출·표현 설명" }), { target: { value: "비공개 연출" } });
    expect(tier()).toBe("local-gpu");
    expect(confirmation().checked).toBe(false);
    fireEvent.click(confirmation());
    const avoid = screen.getByRole("textbox", { name: /피하고 싶은 표현/u });
    fireEvent.change(avoid, { target: { value: "공개 전 설정" } });
    fireEvent.change(avoid, { target: { value: "" } });
    expect(tier()).toBe("local-gpu");
    fireEvent.click(confirmation());
    fireEvent.change(screen.getByLabelText("만화 컷 · 구도 이미지 선택"), {
      target: { files: [new File(["png"], "panel.png", { type: "image/png" })] },
    });
    expect(tier()).toBe("local-gpu");
    await screen.findByAltText("변환 입력 미리보기");
    expect(confirmation().checked).toBe(false);
    fireEvent.click(confirmation());
    expect(tier()).toBe("cloud-free-credit");
    mocks.actorId = "다른 계정";
    page.refresh();
    expect(tier()).toBe("local-gpu");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("공개 확인 후에도 공급자 동의·소진·시뮬레이션·모드·GLB 변경을 실제 전달 도구에 적용한다", async () => {
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    const page = renderRoutedPage("/studio/generate?view=media&projectId=story");
    const section = page.container.querySelector<HTMLElement>("[data-generative-cloud-priority]");
    if (!section) throw new Error("크레딧 패널이 필요합니다.");
    const panel = within(section);
    const publication = () => panel.getByRole<HTMLInputElement>("checkbox", { name: /이미 공개/u });
    const approve = () => fireEvent.click(panel.getByRole("checkbox", { name: /데이터 처리 조건/u }));
    const closed = () => {
      expect(section.querySelector('a[href^="https:"], pre')).toBeNull();
      expect(panel.queryByRole("button", { name: /프롬프트.*복사|JSON 핸드오프/u })).toBeNull();
    };
    const download = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fixture");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const clipboard = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
    try {
      fireEvent.change(screen.getByRole("textbox", { name: "연출·표현 설명" }), { target: { value: "우산을 접는 장면" } });
      closed();
      fireEvent.click(publication());
      closed();
      approve();
      fireEvent.click(panel.getByRole("button", { name: "프롬프트 팩 복사" }));
      await waitFor(() => expect(clipboard).toHaveBeenCalledWith(expect.stringContaining("우산을 접는 장면")));
      fireEvent.click(panel.getByRole("button", { name: /JSON 핸드오프/u }));
      expect(download).toHaveBeenCalledOnce();
      expect(click).toHaveBeenCalledOnce();
      fireEvent.click(panel.getByRole("button", { name: /2순위 무료 크레딧 소진/u }));
      closed();
      fireEvent.click(panel.getByRole("button", { name: "사용자 API 키 연결 가정" }));
      closed();
      fireEvent.click(panel.getByRole("button", { name: "기본 상태로 초기화" }));
      closed();
      approve();
      expect(section.querySelector('a[href^="https:"]')?.getAttribute("href")).toBe("https://flow.google.com");
      fireEvent.click(within(screen.getByRole("group", { name: "변환 방식" })).getByRole("button", { name: /3D → 웹툰/u }));
      expect(publication().checked).toBe(false);
      closed();
      fireEvent.click(publication());
      approve();
      expect(section.querySelector('a[href^="https:"]')?.getAttribute("href")).toBe("https://flow.google.com");
      fireEvent.change(screen.getByLabelText("3D 캐릭터 GLB 선택"), {
        target: { files: [new File(["glb"], "scene.glb", { type: "model/gltf-binary" })] },
      });
      expect(publication().checked).toBe(false);
      closed();
      fireEvent.change(screen.getByRole("textbox", { name: /피하고 싶은 표현/u }), {
        target: { value: "작가 author@example.test" },
      });
      fireEvent.click(publication());
      closed();
      expect(section.textContent).not.toContain("author@example.test");
      expect(panel.queryByRole("checkbox", { name: /데이터 처리 조건/u })).toBeNull();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalledOnce();
      expect(clipboard).toHaveBeenCalledOnce();
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("미디어 주소로 바로 열면 서버 상태를 즉시 한 번 확인한다", async () => {
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    renderRoutedPage("/studio/generate?view=media");
    expect(await screen.findByRole("heading", { name: / 준비됨$/u })).toBeTruthy();
    expect(mocks.status).toHaveBeenCalledOnce();
    expect(currentWorkspace()).toBe("이미지로 만들기");
  });

  it("기존 첫 화면을 유지하고 창작 작업실 탭을 방문할 때 창작 작업실을 처음 마운트한다", async () => {
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    renderPage("layers");
    expect(workspaceNames()).toEqual(["레이어 작화", "이미지 제작", "제작 도구", "이미지로 만들기", "창작 작업실"]);
    expect(currentWorkspace()).toBe("레이어 작화");
    expect(screen.queryByTestId("creative-boundary")).toBeNull();
    expect(mocks.creativeMount).not.toHaveBeenCalled();
    switchWorkspace("창작 작업실");
    await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    expect(mocks.creativeMount).toHaveBeenCalledOnce();
    expect(mocks.creativeScope).toHaveBeenLastCalledWith({ ownerId: "local", projectId: "local" });
    expect(screen.queryByRole("form", { name: "입력 준비" })).toBeNull();
    expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.layerRegion).not.toHaveBeenCalled();
  });

  it("외부 URL로 들어온 창작 입력을 탭 이동과 이전 주소 탐색 뒤에도 유지한다", async () => {
    mocks.actorId = "actor-a";
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    renderRoutedPage("/studio/generate?view=layers&projectId=project-a&aspect=portrait");
    fireEvent.click(screen.getByRole("link", { name: "주소로 창작 열기" }));
    const prompt = await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    expect(mocks.status).not.toHaveBeenCalled();
    fireEvent.change(prompt, { target: { value: "달빛 아래 골목의 수채화" } });
    switchWorkspace("이미지로 만들기");
    expect(mocks.status).toHaveBeenCalledOnce();
    expect(screen.queryByRole("textbox", { name: "창작 이미지 설명" })).toBeNull();
    expect(mocks.creativeUnmount).not.toHaveBeenCalled();
    const location = new URL(screen.getByTestId("page-location").textContent ?? "", "https://toonstudio.test");
    expect(location.searchParams.get("view")).toBe("media");
    expect(location.searchParams.get("projectId")).toBe("project-a");
    expect(location.searchParams.get("aspect")).toBe("portrait");
    switchWorkspace("창작 작업실");
    expect(screen.getByRole("textbox", { name: "창작 이미지 설명" })).toBe(prompt);
    fireEvent.click(screen.getByRole("link", { name: "주소로 레이어 열기" }));
    expect(currentWorkspace()).toBe("레이어 작화");
    fireEvent.click(screen.getByRole("button", { name: "이전 주소" }));
    expect(await screen.findByRole("textbox", { name: "창작 이미지 설명" })).toBe(prompt);
    expect(prompt).toHaveProperty("value", "달빛 아래 골목의 수채화");
    expect(mocks.creativeMount).toHaveBeenCalledOnce();
    expect(mocks.creativeUnmount).not.toHaveBeenCalled();
    expect(mocks.status).toHaveBeenCalledOnce();
  });

  it.each([
    ["projectId=project-a", "project-a"],
    ["id=legacy-project&projectId=ignored-project", "legacy-project"],
    ["", "local"],
  ])("창작 URL %s의 프로젝트와 현재 계정을 작업실 저장 경계로 전달한다", async (query, expectedProject) => {
    mocks.actorId = "actor-a";
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    const result = renderRoutedPage("/studio/generate?view=creative&mode=image-to-3d&aspect=portrait&" + query);
    await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.layerStatus).not.toHaveBeenCalled();
    expect(currentWorkspace()).toBe("창작 작업실");
    expect(mocks.creativeScope).toHaveBeenLastCalledWith({ ownerId: "actor-a", projectId: expectedProject });
    fireEvent.click(screen.getByRole("link", { name: "다음 프로젝트 열기" }));
    expect(mocks.creativeScope).toHaveBeenLastCalledWith({ ownerId: "actor-a", projectId: "project-b" });
    mocks.actorId = "actor-b"; result.refresh();
    expect(mocks.creativeScope).toHaveBeenLastCalledWith({ ownerId: "actor-b", projectId: "project-b" });
    mocks.actorId = null; result.refresh();
    expect(mocks.creativeScope).toHaveBeenLastCalledWith({ ownerId: "local", projectId: "project-b" });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["이미지로 만들기", "창작 작업실"])("%s에서도 원고 저장 실패를 알리고 복귀·재시도 성공 후 경고를 지운다", async (otherWorkspace) => {
    mocks.status.mockResolvedValue({ configured: false, capabilities: [] });
    // 탭 간 저장 알림을 검증하므로 픽셀 직렬화 시간에 좌우되지 않는 작은 실제 원고를 준비한다.
    await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), null);
    renderPage("layers");
    await waitFor(() => expect(screen.getByRole("status", { name: "원고 저장 상태" }).textContent).toContain("자동 저장됨"));
    await waitFor(() => expect(screen.getByRole("button", { name: "새 레이어" }).hasAttribute("disabled")).toBe(false));
    const key = workbenchStorageKey(null);
    const savedBefore = await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key);
    expect(savedBefore).not.toBeNull();
    const initialWrites = deviceCompareAndSet.mock.calls.length;
    const failedCommit = Promise.withResolvers<boolean>();
    deviceCompareAndSet.mockImplementationOnce(() => failedCommit.promise);
    fireEvent.click(screen.getByRole("button", { name: "새 레이어" }));
    switchWorkspace(otherWorkspace);
    expect(screen.getByTestId("layered-workspace-activity").getAttribute("role")).toBe("status");
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("레이어 원고 저장 중")).toBeTruthy();
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledTimes(initialWrites + 1));
    expect(await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, key)).toBe(savedBefore);
    await act(async () => failedCommit.reject(new Error("테스트 저장 공간 부족")));
    await waitFor(() => expect(screen.getByTestId("layered-workspace-activity").getAttribute("role")).toBe("alert"));
    expect(within(screen.getByTestId("layered-workspace-activity")).getByText("테스트 저장 공간 부족")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "레이어 작화 보기" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "레이어 작화, 만들기 방식" }));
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
    switchWorkspace(otherWorkspace);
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
    switchWorkspace("이미지로 만들기");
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
    expect(currentWorkspace()).toBe("레이어 작화");
    expect(screen.queryByRole("form", { name: "입력 준비" })).toBeNull();
    // 이름표에 초점을 두고 Enter로 열어, 고른 항목을 Enter로 정한다.
    const pickByKeyboard = (name: string) => {
      const trigger = screen.getByRole("button", { name: /, 만들기 방식$/u });
      trigger.focus();
      fireEvent.keyDown(trigger, { key: "Enter" });
      const item = screen.getByRole("menuitemcheckbox", { name });
      item.focus();
      expect(document.activeElement).toBe(item);
      fireEvent.keyDown(item, { key: "Enter" });
      expect(currentWorkspace()).toBe(name);
    };
    pickByKeyboard("창작 작업실");
    await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    pickByKeyboard("이미지로 만들기");
    await screen.findByRole("heading", { name: / 준비됨$/u });
    const prompt = screen.getByRole("textbox", { name: "연출·표현 설명" });
    fireEvent.change(prompt, { target: { value: "밤하늘을 향해 천천히 움직이는 카메라" } });
    pickByKeyboard("레이어 작화");
    pickByKeyboard("창작 작업실");
    pickByKeyboard("이미지로 만들기");
    expect(screen.getByRole("textbox", { name: "연출·표현 설명" })).toBe(prompt);
    expect((prompt as HTMLTextAreaElement).value).toBe("밤하늘을 향해 천천히 움직이는 카메라");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("explains an offline server, blocks generation and offers real alternatives", async () => {
    mocks.status.mockRejectedValue(new Error("추론 서버 점검 중"));
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "그림에서 영상까지" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "서버에 연결하지 못했어요." })).toBeTruthy();
    expect(screen.getByText("추론 서버 점검 중")).toBeTruthy();
    expect(screen.queryByTestId("layered-workspace-activity")).toBeNull();
    expect(screen.getByRole("button", { name: /생성 시작/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("link", { name: /내 컴퓨터로 같은 변환 하기/u }).getAttribute("href")).toBe("/studio/ai-lab#ai-runtime");
    expect(screen.getByRole("link", { name: /모션 웹툰으로 직접 연출/u }).getAttribute("href")).toBe("/studio/motion-webtoon");

    const modes = screen.getByRole("group", { name: "변환 방식" });
    fireEvent.click(within(modes).getByRole("button", { name: /2D → 3D 모델/u }));
    expect(within(modes).getByRole("button", { name: /2D → 3D 모델/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /3D 캐릭터 작업실에서 직접 만들기/u }).getAttribute("href")).toBe("/studio/assets/characters/new");
    expect(mocks.create).not.toHaveBeenCalled();
    switchWorkspace("창작 작업실");
    await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    switchWorkspace("이미지로 만들기");
    expect(screen.getByRole("heading", { name: "서버에 연결하지 못했어요." })).toBeTruthy();
    expect(mocks.status).toHaveBeenCalledOnce();
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-3d", ready: true, missing: [] }] });
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    expect(await screen.findByRole("heading", { name: / 준비됨$/u })).toBeTruthy();
    expect(mocks.status).toHaveBeenCalledTimes(2);
  });

  it("submits a ready mode once an image is prepared and tracks the job steps", async () => {
    mocks.status.mockResolvedValue({ configured: true, capabilities: [{ kind: "image-to-video", ready: true, missing: [] }] });
    mocks.create.mockResolvedValue(queuedVideo);
    renderPage();

    expect(await screen.findByRole("heading", { name: / 준비됨$/u })).toBeTruthy();
    const generate = screen.getByRole("button", { name: /생성 시작/u });
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("그림을 넣으면 만들 수 있어요.")).toBeTruthy();

    const file = new File(["png"], "panel.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("만화 컷 · 구도 이미지 선택"), { target: { files: [file] } });
    await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false));
    fireEvent.click(generate);

    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const [input, key] = mocks.create.mock.calls[0] as [{ kind: string; image: string }, string];
    expect(input.kind).toBe("image-to-video");
    expect(input.image).toBe("data:image/png;base64,AAAA");
    expect(key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await screen.findByText("차례 기다리는 중")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "생성 진행 단계" });
    expect(within(steps).getAllByRole("listitem")[1]?.getAttribute("aria-current")).toBe("step");
    switchWorkspace("창작 작업실");
    await screen.findByRole("textbox", { name: "창작 이미지 설명" });
    expect(screen.queryByRole("list", { name: "생성 진행 단계" })).toBeNull();
    expect(screen.getByRole("button", { name: "생성 작업 보기" }).closest('[role="status"]')?.textContent).toContain("차례 기다리는 중");
    fireEvent.click(screen.getByRole("button", { name: "생성 작업 보기" }));
    expect(screen.getByRole("list", { name: "생성 진행 단계" })).toBe(steps);
    switchWorkspace("레이어 작화");
    expect(screen.queryByRole("list", { name: "생성 진행 단계" })).toBeNull();
    expect(screen.getByRole("button", { name: "생성 작업 보기" }).closest('[role="status"]')?.textContent).toContain("차례 기다리는 중");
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

    await screen.findByRole("heading", { name: / 준비됨$/u });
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
    fireEvent.click(within(modes).getByRole("button", { name: /3D → 웹툰/u }));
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

it("영상 편집기 주소로 들어오면 접힌 편집기를 펴고, 접은 뒤 같은 링크를 다시 눌러도 연다", async () => {
  renderRoutedPage("/studio/generate?view=creative&projectId=project-a");
  for (let round = 0; round < 2; round += 1) {
    fireEvent.click(screen.getByRole("link", { name: "영상 편집기 주소" }));
    const fold = document.getElementById("creative-video-editor")?.closest("details");
    await waitFor(() => expect(fold?.open).toBe(true));
    fireEvent.click(screen.getByText("영상 이어 붙이고 편집하기"));
    await waitFor(() => expect(fold?.open).toBe(false));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }
});
