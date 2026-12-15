// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "../planning/story-beats/story-beat-device-store";
import { GeneratedVideoProviderPanel } from "./GeneratedVideoProviderPanel";
import { creativeVideoStorySources } from "./generated-video-batch";
import { GeneratedVideoStorySources } from "./GeneratedVideoStorySources";

const mocks = vi.hoisted(() => ({ load: vi.fn(), projects: vi.fn(), startBatch: vi.fn(), start: vi.fn(), initialize: vi.fn(), dispose: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("../ai/studio-lora-fal", () => ({ loadStudioFalApiKey: () => "fixture-not-a-real-key" }));
vi.mock("../ai/studio-lora-job-scope", () => ({ studioLoraAccountScope: () => "unit-scope", subscribeStudioLoraConnection: () => () => undefined }));
vi.mock("../planning/story-beats/story-beat-device-store", async (importOriginal) => ({ ...await importOriginal<typeof import("../planning/story-beats/story-beat-device-store")>(), loadPlotrDocument: mocks.load }));
vi.mock("../project/project-library-reader", () => ({ readStudioProjectLibrary: mocks.projects }));
vi.mock("./generated-video-provider-manager", () => {
  const snapshot = { jobs: [], busy: false, ready: true, error: "", activeBatchId: null };
  return { createGeneratedVideoProviderManager: () => ({ subscribe: () => () => undefined, getSnapshot: () => snapshot,
    initialize: mocks.initialize, dispose: mocks.dispose, startBatch: mocks.startBatch, start: mocks.start }) };
});
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function document(projectId = "current") {
  const original = createPlotrDocumentFromTemplate(projectId, "rofan");
  return { ...original, title: projectId, cuts: original.cuts.map((cut, index) => ({ ...cut, sceneTitle: `${projectId} 장면 ${index}`, generatedImage: {
    dataUrl: image, width: 1, height: 1, prompt: "원본", model: "fixture", inputFingerprint: "original", createdAtIso: "2026-12-09T00:00:00.000Z",
  } })) };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => {
  mocks.load.mockReset().mockImplementation(async (projectId: string) => document(projectId));
  mocks.projects.mockReset().mockReturnValue({ projects: [{ id: "current", title: "현재 작품", status: "active" }, { id: "other", title: "다른 실제 작품", status: "active" }, { id: "deleted", title: "휴지통 작품", status: "trashed" }] });
  mocks.startBatch.mockReset().mockResolvedValue(undefined); mocks.start.mockReset(); mocks.initialize.mockReset(); mocks.dispose.mockReset();
});
afterEach(cleanup);

describe("실제 원고 컷 선택과 명시 접수 UI", () => {
  it("생성 원본3컷을 선택하고 비용을 확인한 사용자 클릭만 배치 manager에 전달한다", async () => {
    render(<GeneratedVideoProviderPanel ownerId="owner" projectId="current" image={null} onGenerated={() => undefined} />);
    const source = screen.getByTestId("generated-video-story-sources");
    await waitFor(() => expect(within(source).getAllByRole("checkbox")).toHaveLength(document().cuts.length));
    for (const checkbox of within(source).getAllByRole("checkbox").slice(0, 3)) fireEvent.click(checkbox);
    fireEvent.change(screen.getByLabelText("움직임·카메라·대사 설명"), { target: { value: "천천히 전진" } });
    const button = screen.getByRole("button", { name: "선택한 3컷 일괄 생성" }); expect(button instanceof HTMLButtonElement && button.disabled).toBe(true);
    expect(mocks.startBatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "선택한 영상 생성 비용이 내 fal 계정에 청구될 수 있음을 확인했어요." }));
    fireEvent.click(button);
    expect(mocks.startBatch).toHaveBeenCalledOnce();
    const [items, current] = mocks.startBatch.mock.calls[0] ?? []; expect(items).toHaveLength(3);
    expect(items[0].input).toMatchObject({ image, resolution: "720p", costConfirmed: true });
    expect(items[0].input.prompt).toContain("천천히 전진"); expect(current()).toBe(true);
    fireEvent.change(screen.getByLabelText("움직임·카메라·대사 설명"), { target: { value: "다른 움직임" } }); expect(current()).toBe(false);
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("실제 지원 해상도만 노출하고 설정 변경 시 비용 확인을 초기화한다", async () => {
    render(<GeneratedVideoProviderPanel ownerId="owner" projectId="current" image={image} onGenerated={() => undefined} />);
    const engine = screen.getByLabelText("영상 엔진"); const resolution = screen.getByLabelText("공급자 생성 해상도");
    expect(within(resolution).getAllByRole("option").map((option) => option.textContent)).toEqual(["720p", "1080p"]);
    fireEvent.change(engine, { target: { value: "seedance" } });
    expect(within(resolution).getAllByRole("option").map((option) => option.textContent)).toEqual(["480p", "720p"]);
    fireEvent.change(engine, { target: { value: "kling" } });
    expect(within(resolution).getAllByRole("option")).toHaveLength(1); expect(resolution instanceof HTMLSelectElement && resolution.value).toBe("provider-default");
    const confirmation = screen.getByRole("checkbox", { name: "선택한 영상 생성 비용이 내 fal 계정에 청구될 수 있음을 확인했어요." });
    fireEvent.click(confirmation); fireEvent.change(engine, { target: { value: "veo" } }); expect(confirmation instanceof HTMLInputElement && confirmation.checked).toBe(false);
  });
  it("작품 선택에는 기기에 실제 저장한 작품을 쓰고 휴지통 작품·고정 예시를 추가하지 않는다", async () => {
    const change = vi.fn(); render(<GeneratedVideoProviderPanel ownerId="owner" projectId="current" image={null} onGenerated={() => undefined} onProjectChange={change} />);
    const select = await screen.findByLabelText("기기에 저장된 작품");
    await waitFor(() => expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["현재 작품", "다른 실제 작품"]));
    fireEvent.change(select, { target: { value: "other" } }); expect(change).toHaveBeenCalledWith("other"); expect(mocks.startBatch).not.toHaveBeenCalled();
  });
  it("계정·작품이 바뀐 뒤 늦은 원고 로드는 새 선택 화면에 나타나지 않는다", async () => {
    const old = deferred<ReturnType<typeof document>>(); mocks.load.mockImplementation((projectId: string) => projectId === "old" ? old.promise : Promise.resolve(document(projectId)));
    const selection = vi.fn(); const view = render(<GeneratedVideoStorySources ownerId="old-owner" projectId="old" disabled={false} onSelection={selection} />);
    view.rerender(<GeneratedVideoStorySources ownerId="new-owner" projectId="new" disabled={false} onSelection={selection} />);
    await screen.findByText("1. new 장면 0"); old.resolve(document("old"));
    await waitFor(() => expect(screen.queryByText("1. old 장면 0")).toBeNull());
    expect(screen.getAllByRole("checkbox").every((checkbox) => checkbox instanceof HTMLInputElement && !checkbox.checked)).toBe(true);
    expect(selection.mock.calls.every(([value]) => value.length === 0)).toBe(true);
  });
});

describe("저장한 샷 구성 인계", () => {
  const shots = creativeVideoStorySources(["비 내리는 거리", "거리 끝으로 이동"].map((userPrompt) => ({ dataUrl: image, id: "still", userPrompt })));
  const props = { image, ownerId: "owner", projectId: "current", onGenerated: () => undefined };
  const confirm = () => screen.getByRole("checkbox", { name: /선택한 영상 생성 비용/ });
  it("기존 단일 입력과 분리하고 준비나 교체 시 자동 접수하지 않는다", async () => {
    const clear = vi.fn();
    const view = render(<GeneratedVideoProviderPanel {...props} imageDirection="기본 동작" />);
    const single = "움직임·카메라·대사 설명";
    fireEvent.change(screen.getByLabelText(single), { target: { value: "사용자 동작" } });
    fireEvent.click(confirm());
    view.rerender(<GeneratedVideoProviderPanel {...props} imageDirection="기본 동작" shots={shots} onClearShots={clear} />);
    expect(screen.queryByTestId("generated-video-story-sources")).toBeNull();
    expect(screen.queryByRole("button", { name: "선택한 엔진으로 생성" })).toBeNull();
    const submit = screen.getByRole("button", { name: "선택한 2컷 일괄 생성" });
    expect(submit instanceof HTMLButtonElement && submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("모든 장면에 덧붙일 설명"), { target: { value: "어두운 조명" } });
    fireEvent.click(confirm());
    expect(mocks.startBatch).not.toHaveBeenCalled();
    fireEvent.click(submit);
    expect(mocks.startBatch).toHaveBeenCalledOnce();
    const [items, current] = mocks.startBatch.mock.calls[0] ?? [];
    expect(items[0].input.prompt).toBe("비 내리는 거리\n\n어두운 조명");
    expect(items[1].input.prompt).toBe("거리 끝으로 이동\n\n어두운 조명");
    expect(current()).toBe(true);
    fireEvent.click(confirm());
    view.rerender(<GeneratedVideoProviderPanel {...props} imageDirection="기본 동작" shots={[...shots].reverse()} onClearShots={clear} />);
    expect(current()).toBe(false);
    expect(submit instanceof HTMLButtonElement && submit.disabled).toBe(true);
    expect(screen.queryByDisplayValue("어두운 조명")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "샷 선택 해제" }));
    expect(clear).toHaveBeenCalledOnce();
    view.rerender(<GeneratedVideoProviderPanel {...props} imageDirection="기본 동작" />);
    expect(screen.getByDisplayValue("사용자 동작")).toBe(screen.getByLabelText(single));
    await screen.findByText("1. current 장면 0");
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("원본이 바뀌면 이전 자동 지시와 비용 확인을 해제한다", async () => {
    const view = render(<GeneratedVideoProviderPanel {...props} imageDirection="기본 동작" />);
    await screen.findByText("1. current 장면 0");
    expect(screen.getByDisplayValue("기본 동작")).toBeTruthy();
    fireEvent.click(confirm());
    view.rerender(<GeneratedVideoProviderPanel {...props} image={null} />);
    expect(screen.queryByDisplayValue("기본 동작")).toBeNull();
    expect(confirm()).toHaveProperty("checked", false);
  });
});
