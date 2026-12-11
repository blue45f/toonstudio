// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { CreativeMediaWorkbench } from "./CreativeMediaWorkbench";
import type { CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import type { CreativeArtifact, CreativeReference, CreativeRequest } from "./creative-provider-schema";
import type { CreativeTool } from "./creative-tool-catalog";
import { studioLineartHandoffs } from "./creative-lineart-handoff";

interface ManagerOptions { ownerId: string; projectId: string; key: () => string }
interface ManagerFixture {
  options: ManagerOptions;
  initialize: Mock<() => Promise<void>>;
  dispose: Mock<() => void>;
  refresh: Mock<(id: string) => Promise<void>>;
  start: Mock<(request: CreativeRequest) => Promise<string | null>>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => { ready: boolean; busy: boolean; jobs: never[]; error: string; legacyImportAvailable?: boolean };
}
const mocks = vi.hoisted(() => ({
  key: "fixture-first-key", listeners: new Set<() => void>(), managers: Array<ManagerFixture>(),
  create: vi.fn<(options: ManagerOptions) => ManagerFixture>(),
  read: vi.fn<(file: File, role: CreativeReference["role"], signal?: AbortSignal) => Promise<CreativeReference>>(),
  transferError: vi.fn<(error: unknown) => void>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../../ai/studio-lora-fal", () => ({ loadStudioFalApiKey: () => mocks.key }));
vi.mock("../../ai/studio-lora-job-scope", () => ({
  studioLoraAccountScope: (key: string, ownerId: string) => `${ownerId}:${key}`,
  subscribeStudioLoraConnection: (listener: () => void) => { mocks.listeners.add(listener); return () => { mocks.listeners.delete(listener); }; },
}));
vi.mock("./creative-job-manager", () => ({ createCreativeJobManager: mocks.create }));
vi.mock("./creative-input", () => ({ readCreativeReference: mocks.read }));
vi.mock("./CreativeToolComposer", () => ({
  CreativeToolComposer: ({ tool, connected, ready, initialReference, onLocalResult }: { onLocalResult: (artifact: CreativeArtifact) => void; tool: CreativeTool; connected: boolean; ready: boolean; initialReference?: CreativeReference }) =>
    <div data-testid="composer-state" data-tool={tool.id} data-connected={String(connected)} data-ready={String(ready)} data-reference={initialReference?.id ?? ""}>
      <button type="button" onClick={() => onLocalResult({ kind: "video", name: "turn.webm", blob: new Blob(["turn"], { type: "video/webm" }) })}>회전 영상 출력</button>
    </div>,
}));
vi.mock("./CreativeJobHistory", () => ({
  CreativeJobHistory: ({ onReuse, onLayer, onLayers, onLineart }: { onReuse: (artifact: CreativeArtifact) => void; onLayer: (artifact: CreativeArtifact, stage: "lineart" | "coloring") => void; onLayers?: CreativeLayersHandoff; onLineart?: (artifact: CreativeArtifact) => void }) => <>
    <button type="button" onClick={() => onReuse({ blob: new Blob(["fixture"], { type: "image/png" }), name: "saved.png", kind: "image" })}>저장 결과 이어쓰기</button>
    <button type="button" onClick={() => onLayer({ blob: new Blob(["fixture"], { type: "image/png" }), name: "saved.png", kind: "image" }, "lineart")}>선화로 이어쓰기</button>
    <button type="button" onClick={() => onLayer({ blob: new Blob(["fixture"], { type: "image/png" }), name: "saved.png", kind: "image" }, "coloring")}>채색으로 이어쓰기</button>
    <button type="button" onClick={() => { void onLayers?.(new File(["8BPS"], "layers.psd", { type: "image/vnd.adobe.photoshop" }), new AbortController().signal).catch(mocks.transferError); }}>분리 레이어로 이어쓰기</button>
    <button type="button" disabled={!onLineart} onClick={() => onLineart?.({ blob: new Blob(["fixture"], { type: "image/png" }), name: "saved.png", kind: "image" })}>편집 가능한 선화로 보내기</button>
  </>,
}));
vi.mock("./CreativeArtifactGallery", () => ({ CreativeArtifactGallery: ({ artifacts, onReuse, onVideo, originId }: { artifacts: CreativeArtifact[]; onReuse: (artifact: CreativeArtifact) => void; onVideo: (artifact: CreativeArtifact, originId: string) => void; originId: string }) =>
  <div data-testid="local-result">{artifacts.map((item) => <div key={item.name}>
    <button type="button" onClick={() => onReuse(item)}>로컬 참조 연결</button>
    <button type="button" onClick={() => onVideo(item, originId)}>로컬 편집 연결</button>
  </div>)}</div> }));

const reference: CreativeReference = { id: "saved-source", name: "saved.png", kind: "image", role: "source", dataUrl: "data:image/png;base64,c2F2ZWQ=", width: 400, height: 200 };
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
function RouteControls() {
  const navigate = useNavigate(); const location = useLocation();
  return <>
    <button type="button" onClick={() => navigate("?view=images")}>상위 이미지 탭</button>
    <button type="button" onClick={() => navigate(-1)}>뒤로가기</button>
    <button type="button" onClick={() => navigate({ pathname: location.pathname, search: location.search, hash: "#review" })}>앵커 이동</button>
    <output data-testid="route-state">{location.pathname + location.search + location.hash}</output>
  </>;
}
function mount(ownerId = "owner", projectId = "project-one") {
  const video = vi.fn<(artifact: CreativeArtifact, id: string) => void>();
  const layer = vi.fn<(artifact: CreativeArtifact, stage: "lineart" | "coloring", signal: AbortSignal) => Promise<void>>().mockResolvedValue(undefined);
  const layers = vi.fn<CreativeLayersHandoff>().mockResolvedValue(undefined);
  const ui = (owner: string, project: string) => <MemoryRouter initialEntries={["/studio/generate?view=media", "/studio/generate?view=tools&tool=image-create"]} initialIndex={1}>
    <RouteControls />
    <CreativeMediaWorkbench ownerId={owner} projectId={project} onVideo={video} onLayer={layer} onLayers={layers} />
  </MemoryRouter>;
  const view = render(ui(ownerId, projectId));
  return { ...view, scope: (owner: string, project: string) => view.rerender(ui(owner, project)), video, layer, layers };
}
function selectTool(id: string): void {
  const item = document.querySelector<HTMLButtonElement>(`button[data-creative-tool="${id}"]`);
  if (!item) throw new Error("도구 버튼을 찾지 못했어요."); fireEvent.click(item);
}
function deferLayer(view: ReturnType<typeof mount>) {
  const pending = deferred<void>(); const delivered = vi.fn();
  view.layer.mockImplementation(async (_artifact, _stage, signal) => {
    await pending.promise; signal.throwIfAborted(); delivered();
  });
  return { pending, delivered };
}
const ROUTE_CHANGES = [
  { label: "상위 이미지 탭", path: "/studio/generate?view=images" },
  { label: "뒤로가기", path: "/studio/generate?view=media" },
  { label: "앵커 이동", path: "/studio/generate?view=tools&tool=image-create#review" },
];
beforeEach(() => {
  mocks.key = "fixture-first-key"; mocks.listeners.clear(); mocks.managers.length = 0;
  mocks.read.mockReset().mockResolvedValue(reference);
  mocks.transferError.mockReset();
  mocks.create.mockReset().mockImplementation((options) => {
    const snapshot = { ready: true, busy: false, jobs: [], error: "" };
    const manager: ManagerFixture = { options, initialize: vi.fn().mockResolvedValue(undefined), dispose: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined),
      start: vi.fn().mockResolvedValue("job-created"), subscribe: () => () => undefined, getSnapshot: () => snapshot };
    mocks.managers.push(manager); return manager;
  });
});
afterEach(() => {
  cleanup(); const pending = studioLineartHandoffs.visible("owner"); if (pending) studioLineartHandoffs.discard(pending.id, "owner");
});

describe("제작 작업실의 계정·프로젝트 범위와 지연 결과", () => {
  it("로컬 회전 영상은 Fal 이력과 구분하고 영상 만들기의 참조로 보낸다", async () => {
    mocks.key = "";
    const { video } = mount();
    selectTool("clay-renderer");
    fireEvent.click(screen.getByText("회전 영상 출력"));
    fireEvent.click(screen.getByText("로컬 편집 연결"));
    expect(video).toHaveBeenCalledWith(expect.objectContaining({ name: "turn.webm" }), "local-render", true);
    mocks.read.mockResolvedValue({ ...reference, kind: "video", dataUrl: "data:video/webm;base64,AAAA", durationSec: 3 });
    fireEvent.click(screen.getByText("로컬 참조 연결"));
    await waitFor(() => expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("video-create"));
    expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe(reference.id);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("현재 원장을 읽었더라도 이전 작업 확인 전에는 유료 폼을 준비 완료로 표시하지 않는다", () => {
    const create = mocks.create.getMockImplementation(); if (!create) throw new Error("fixture 누락");
    mocks.create.mockImplementation((options) => {
      const manager = create(options); const snapshot = { ...manager.getSnapshot(), legacyImportAvailable: true };
      manager.getSnapshot = () => snapshot; return manager;
    });
    mount();
    expect(screen.getByTestId("composer-state").getAttribute("data-ready")).toBe("false");
    expect(mocks.managers[0]?.start).not.toHaveBeenCalled();
  });
  it("키가 없어도 로컬 도구를 열고 유료 manager를 만들지 않는다", () => {
    mocks.key = ""; mount(); selectTool("image-resize");
    const categories = screen.getByRole("group", { name: "도구 분류" });
    expect(within(categories).getByRole("button", { name: "전체", pressed: true })).toBeTruthy();
    expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("image-resize");
    expect(screen.getByTestId("composer-state").getAttribute("data-connected")).toBe("false");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("저장된 결과를 실제 읽기 함수로 검증한 뒤 이미지 재창작 입력에 전달한다", async () => {
    mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" }));
    await waitFor(() => expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe(reference.id));
    expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("image-recreate");
    const file = mocks.read.mock.calls[0]?.[0]; expect(file?.name).toBe("saved.png"); expect(file?.type).toBe("image/png");
    expect(mocks.read.mock.calls[0]?.[1]).toBe("source"); expect(mocks.managers[0]?.start).not.toHaveBeenCalled();
  });
  it("프로젝트 전환은 이전 manager를 해제하고 늦게 디코드된 원본을 새 프로젝트에 붙이지 않는다", async () => {
    const pending = deferred<CreativeReference>(); mocks.read.mockReturnValueOnce(pending.promise);
    const view = mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" }));
    const signal = mocks.read.mock.calls[0]?.[2]; const old = mocks.managers[0];
    view.scope("owner", "project-two");
    expect(old?.dispose).toHaveBeenCalledOnce(); expect(signal?.aborted).toBe(true);
    expect(mocks.managers[1]?.options).toMatchObject({ ownerId: "owner", projectId: "project-two" });
    await act(async () => { pending.resolve(reference); await pending.promise; });
    expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe("");
    expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("image-create");
  });
  it("API 키 전환은 이전 manager의 키 접근을 닫고 이전 키의 지연 결과를 버린다", async () => {
    const pending = deferred<CreativeReference>(); mocks.read.mockReturnValueOnce(pending.promise);
    mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" }));
    const signal = mocks.read.mock.calls[0]?.[2]; const old = mocks.managers[0];
    await act(async () => { mocks.key = "fixture-second-key"; for (const listener of [...mocks.listeners]) listener(); });
    expect(old?.dispose).toHaveBeenCalledOnce(); expect(old?.options.key()).toBe(""); expect(signal?.aborted).toBe(true);
    expect(mocks.managers[1]?.options.key()).toBe("fixture-second-key");
    await act(async () => { pending.resolve(reference); await pending.promise; });
    expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe("");
  });
  it("결과를 읽는 동안 사용자가 다른 도구를 고르면 늦은 읽기가 그 선택을 덮어쓰지 않는다", async () => {
    const pending = deferred<CreativeReference>(); mocks.read.mockReturnValueOnce(pending.promise);
    mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" })); const signal = mocks.read.mock.calls[0]?.[2];
    selectTool("background-remove");
    await act(async () => { pending.resolve(reference); await pending.promise; });
    expect(signal?.aborted).toBe(true);
    expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("background-remove");
    expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe("");
  });
  it("작업실을 닫으면 읽기를 취소하고 manager를 한 번만 해제한다", async () => {
    const pending = deferred<CreativeReference>(); mocks.read.mockReturnValueOnce(pending.promise);
    const view = mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" }));
    const signal = mocks.read.mock.calls[0]?.[2]; view.unmount();
    await act(async () => { pending.resolve(reference); await pending.promise; });
    expect(signal?.aborted).toBe(true); expect(mocks.managers[0]?.dispose).toHaveBeenCalledOnce();
  });
  it.each(ROUTE_CHANGES)("$label 이동 뒤 늦은 참조가 제작 도구 화면을 다시 열지 않는다", async ({ label, path }) => {
    const pending = deferred<CreativeReference>(); mocks.read.mockReturnValueOnce(pending.promise);
    mount(); fireEvent.click(screen.getByRole("button", { name: "저장 결과 이어쓰기" }));
    const signal = mocks.read.mock.calls[0]?.[2];
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(reference); await pending.promise; });
    expect(screen.getByTestId("route-state").textContent).toBe(path);
    expect(screen.getByTestId("composer-state").getAttribute("data-reference")).toBe("");
    expect(screen.queryByText(/결과를 참조로 연결했어요/u)).toBeNull();
  });
  it.each(ROUTE_CHANGES)("$label 이동은 부모 레이어 전달도 취소하고 이전 오류를 표시하지 않는다", async ({ label, path }) => {
    const view = mount(); const { pending, delivered } = deferLayer(view);
    fireEvent.click(screen.getByRole("button", { name: "선화로 이어쓰기" }));
    const signal = view.layer.mock.calls[0]?.[2];
    expect(signal).toBeInstanceOf(AbortSignal); expect(signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).not.toHaveBeenCalled(); expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("route-state").textContent).toBe(path);
  });
  it.each(["project", "key", "unmount"] as const)("%s 범위 해제는 진행 중인 부모 레이어 전달까지 취소한다", async (change) => {
    const view = mount(); const { pending, delivered } = deferLayer(view);
    fireEvent.click(screen.getByRole("button", { name: "선화로 이어쓰기" }));
    const signal = view.layer.mock.calls[0]?.[2]; const old = mocks.managers[0];
    if (change === "project") view.scope("owner", "project-two");
    else if (change === "key") await act(async () => { mocks.key = "fixture-second-key"; for (const listener of [...mocks.listeners]) listener(); });
    else view.unmount();
    expect(signal?.aborted).toBe(true); expect(old?.dispose).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).not.toHaveBeenCalled(); expect(screen.queryByRole("alert")).toBeNull();
  });
  it("다른 도구 선택은 지연된 레이어 전달과 그 오류를 취소한다", async () => {
    const view = mount(); const { pending, delivered } = deferLayer(view);
    fireEvent.click(screen.getByRole("button", { name: "선화로 이어쓰기" }));
    const signal = view.layer.mock.calls[0]?.[2]; selectTool("background-remove");
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).not.toHaveBeenCalled(); expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("composer-state").getAttribute("data-tool")).toBe("background-remove");
  });
  it("새 레이어 전달은 이전 전달을 취소하고 새 signal과 선택한 단계를 넘긴다", async () => {
    const view = mount(); const { pending, delivered } = deferLayer(view);
    fireEvent.click(screen.getByRole("button", { name: "선화로 이어쓰기" }));
    const previous = view.layer.mock.calls[0]?.[2];
    fireEvent.click(screen.getByRole("button", { name: "채색으로 이어쓰기" }));
    const current = view.layer.mock.calls[1]?.[2];
    expect(previous?.aborted).toBe(true); expect(current?.aborted).toBe(false); expect(current).not.toBe(previous);
    expect(view.layer.mock.calls.map((call) => call[1])).toEqual(["lineart", "coloring"]);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).toHaveBeenCalledOnce(); expect(screen.queryByRole("alert")).toBeNull();
  });
  it.each(ROUTE_CHANGES)("$label 이동은 분리 레이어 묶음의 전달도 중단한다", async ({ label }) => {
    const view = mount(); const pending = deferred<void>(); const delivered = vi.fn();
    view.layers.mockImplementation(async (_file, signal) => { await pending.promise; signal.throwIfAborted(); delivered(); });
    fireEvent.click(screen.getByRole("button", { name: "분리 레이어로 이어쓰기" }));
    expect(view.layers.mock.calls[0]?.[0].name).toBe("layers.psd");
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(view.layers.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).not.toHaveBeenCalled();
    expect(mocks.transferError).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
  });
  it("계정·작품 전환 후 이전 레이어 묶음을 새 원고에 전달하지 않는다", async () => {
    const view = mount(); const pending = deferred<void>(); const delivered = vi.fn();
    view.layers.mockImplementation(async (_file, signal) => { await pending.promise; signal.throwIfAborted(); delivered(); });
    fireEvent.click(screen.getByRole("button", { name: "분리 레이어로 이어쓰기" }));
    view.scope("another-owner", "another-project");
    expect(view.layers.mock.calls[0]?.[1].aborted).toBe(true);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(delivered).not.toHaveBeenCalled();
    expect(mocks.transferError).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
  });
});

describe("기존 작품 라이브러리로 보내는 선화 대기", () => {
  it("media 프로젝트를 원고로 추정하지 않고 라이브러리 선택 전에는 변환·생성·삽입하지 않는다", () => {
    const view = mount(); fireEvent.click(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" }));
    expect(studioLineartHandoffs.pending("owner")).toMatchObject({ sourceProjectId: "project-one", binding: null, result: null, applied: false });
    expect(screen.getByRole("link", { name: "원고 고르기" }).getAttribute("href")).toBe("/studio");
    expect(screen.getByTestId("route-state").textContent).toContain("/studio/generate");
    expect(view.layer).not.toHaveBeenCalled(); expect(mocks.managers[0]?.start).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "원고 고르기" }));
    expect(screen.getByTestId("route-state").textContent).toBe("/studio");
    view.unmount(); expect(studioLineartHandoffs.pending("owner")?.name).toBe("saved.png");
  });

  it.each(["project", "account", "key", "unmount"] as const)("%s 변경은 아직 라이브러리로 넘기지 않은 대기를 폐기한다", async (change) => {
    const view = mount(); fireEvent.click(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" }));
    expect(studioLineartHandoffs.pending("owner")).not.toBeNull();
    if (change === "project") view.scope("owner", "project-two");
    if (change === "account") view.scope("other", "project-one");
    if (change === "key") await act(async () => { mocks.key = "second-key"; for (const listener of [...mocks.listeners]) listener(); });
    if (change === "unmount") view.unmount();
    expect(studioLineartHandoffs.pending("owner")).toBeNull();
  });

  it("게스트는 전달을 시작할 수 없고 취소는 원본 작업 삭제를 호출하지 않는다", () => {
    const guest = mount("local"); expect(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" })).toHaveProperty("disabled", true); guest.unmount();
    const view = mount(); fireEvent.click(screen.getByRole("button", { name: "편집 가능한 선화로 보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "전달 취소" })); expect(studioLineartHandoffs.pending("owner")).toBeNull();
    expect(view.layer).not.toHaveBeenCalled(); expect(mocks.managers[1]?.start).not.toHaveBeenCalled();
  });
});
