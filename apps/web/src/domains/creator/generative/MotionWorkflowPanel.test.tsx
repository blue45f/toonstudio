// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionWorkflowPanel } from "./MotionWorkflowPanel";
import { MotionProductionContext, type MotionProductionRuntime } from "./motion-production-context";
import { buildMotionPayload, initialMotionFields, motionInputFingerprint, motionScope, type MotionJob } from "./motion-production-contract";
import { createMotionProductionManager } from "./motion-production-manager";
import { createMotionWorkflow, motionWorkflowStorageKey, type MotionWorkflowRequest } from "./motion-workflow-editor";
import { serializeMotionWorkflow } from "./motion-workflow";
import { createMotionWorkflowRepository, type MotionWorkflowSaved } from "./motion-workflow-storage";
import * as databaseRuntime from "../workspace/local-database-runtime";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => { const translate = (ko: string) => ko; return { useBilingual: () => translate }; });
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const scope = { ownerId: "owner", projectId: "project" };
function fixture() {
  const values = new Map<string, string>();
  const db = {
    kvGet: vi.fn(async (namespace: string, key: string) => values.get(namespace + ":" + key) ?? null),
    kvCompareAndSet: vi.fn(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      const id = namespace + ":" + key; if ((values.get(id) ?? null) !== expected) return false;
      if (next === null) values.delete(id); else values.set(id, next); return true;
    }),
  };
  const repository = createMotionWorkflowRepository({ database: async () => db, exclusive: async (_key, task) => task() });
  return { repository, db, values };
}
async function ready() { await waitFor(() => expect(screen.getByRole("region", { name: "제작 흐름" }).getAttribute("aria-busy")).toBe("false")); }
async function open(onPrepare = vi.fn(), store = fixture()) {
  const view = render(<MotionWorkflowPanel {...scope} onPrepare={onPrepare} repository={store.repository} />);
  await ready(); return { view, onPrepare, ...store };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 약속이 아직 준비되지 않았어요."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function fieldValue(label: string): string | null {
  const field = screen.getByLabelText(label);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : null;
}
function importFile(text: () => Promise<string>) {
  const file = new File(["{}"], "flow.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: text });
  fireEvent.change(screen.getByLabelText("흐름 JSON 가져오기 · 512KiB 이하"), { target: { files: [file] } });
}

describe("시각 제작 흐름", () => {
  it("연결과 작업 순서를 표시하고 준비 클릭 전후에도 자동 실행하지 않는다", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const { onPrepare } = await open();
    expect(within(screen.getByRole("list", { name: "흐름 단계" })).getAllByRole("button")).toHaveLength(3);
    expect(within(screen.getByRole("list", { name: "흐름 연결 목록" })).getAllByRole("listitem")).toHaveLength(2);
    expect(onPrepare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    expect(within(screen.getByRole("list", { name: "계획한 작업 순서" })).getAllByRole("listitem")).toHaveLength(3);
    expect(onPrepare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    expect(onPrepare).toHaveBeenCalledTimes(1);
    expect(onPrepare).toHaveBeenCalledWith({ id: expect.stringMatching(/^prepare-/u), operation: "text-to-video", prompt: "인물이 창밖의 비를 바라보고 카메라가 천천히 다가간다." });
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("선택 경로의 작업 순서")).toBeTruthy();
  });

  it("원본 지시가 바뀌면 이전 계획을 무효화하며 다음 준비는 새 지시를 사용한다", async () => {
    const { onPrepare } = await open();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.change(screen.getByLabelText("장면과 움직임 지시"), { target: { value: "바람에 잎이 흔들린다." } });
    expect(screen.queryByRole("list", { name: "계획한 작업 순서" })).toBeNull();
    expect(screen.getAllByText("변경됨 · 검토 필요")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 워크벤치에 준비" }));
    expect(onPrepare).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: "바람에 잎이 흔들린다." }));
  });

  it("순환 연결을 거절하고 이미 존재하던 연결을 보존한다", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("보낼 단계"), { target: { value: "motion" } });
    fireEvent.change(screen.getByLabelText("받을 단계"), { target: { value: "motion" } });
    fireEvent.change(screen.getByLabelText("받을 입력"), { target: { value: "video" } });
    fireEvent.click(screen.getByRole("button", { name: "연결 추가" }));
    expect(screen.getByRole("alert").textContent).toContain("순환 연결");
    expect(within(screen.getByRole("list", { name: "흐름 연결 목록" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("필수 입력을 끊은 초안은 저장할 수 있지만 계획과 제작 준비는 막는다", async () => {
    const { onPrepare, repository } = await open();
    fireEvent.click(screen.getByRole("button", { name: "연결 제거: 장면 설명 → 영상 생성 · 장면 설명" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    await ready(); expect(await repository.load(scope)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    expect(screen.getByRole("alert").textContent).toContain("필요한 입력");
    expect(onPrepare).not.toHaveBeenCalled();
  });

  it("저장·복원은 계정과 작품 범위를 구분하고 편집만으로 저장하지 않는다", async () => {
    const { view, repository, db } = await open();
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "내 첫 작품" } });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    await ready(); expect((await repository.load(scope))?.value.title).toBe("내 첫 작품");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "저장하지 않은 수정" } });
    fireEvent.click(screen.getByRole("button", { name: "저장한 흐름 다시 불러오기" }));
    await ready(); expect(fieldValue("흐름 제목")).toBe("내 첫 작품");
    view.rerender(<MotionWorkflowPanel ownerId="other-owner" projectId="project" onPrepare={vi.fn()} repository={repository} />);
    await ready();
    expect(fieldValue("흐름 제목")).toBe("새 영상 제작 흐름");
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="other-project" onPrepare={vi.fn()} repository={repository} />);
    await ready();
    expect(fieldValue("흐름 제목")).toBe("새 영상 제작 흐름");
    view.rerender(<MotionWorkflowPanel {...scope} onPrepare={vi.fn()} repository={repository} />);
    await ready();
    expect(fieldValue("흐름 제목")).toBe("내 첫 작품");
  });

  it("깨진 SQLite 저장값은 편집 후에도 오류를 유지하고 저장을 막으며 원문을 보존한다", async () => {
    const store = fixture(); const key = "studio-motion-workflow:" + JSON.stringify([scope.ownerId, scope.projectId]);
    store.values.set(key, "{damaged"); await open(vi.fn(), store);
    expect(screen.getByRole("alert").textContent).toContain("기존 저장값은 그대로");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "복구할 새 초안" } });
    expect(screen.getByRole("alert").textContent).toContain("기존 저장값은 그대로");
    const save = screen.getByRole("button", { name: "현재 흐름 저장" });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(true); fireEvent.click(save);
    expect(store.db.kvCompareAndSet).not.toHaveBeenCalled(); expect(store.values.get(key)).toBe("{damaged");
  });

  it("저장 공간 오류를 보고하고 초안을 보존하며 저장 완료로 표시하지 않는다", async () => {
    const { db } = await open();
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "저장 못 한 작품" } });
    db.kvCompareAndSet.mockRejectedValueOnce(new Error("제작 흐름을 저장하지 못했어요."));
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    await ready(); expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(fieldValue("흐름 제목")).toBe("저장 못 한 작품");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
  });

  it("초기 읽기 실패 후 명시 재시도로 빈 저장소를 확인하면 편집한 초안을 보관할 수 있다", async () => {
    const store = fixture(); store.db.kvGet.mockRejectedValueOnce(new Error("temporary"));
    await open(vi.fn(), store); expect(screen.getByRole("alert").textContent).toContain("기존 저장값은 그대로");
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "복구 중 편집한 초안" } });
    fireEvent.click(screen.getByRole("button", { name: "저장한 흐름 다시 불러오기" })); await ready();
    expect(screen.queryByRole("alert")).toBeNull(); expect(fieldValue("흐름 제목")).toBe("복구 중 편집한 초안");
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" })); await ready();
    expect((await store.repository.load(scope))?.value.title).toBe("복구 중 편집한 초안");
  });

  it("캐시된 저장소 개방 실패는 실제 재불러오기 버튼을 눌렀을 때만 해제한다", async () => {
    const store = fixture(); let retried = false;
    const retry = vi.spyOn(databaseRuntime, "retryFailedStudioLocalDatabaseOpen").mockImplementation(async () => { retried = true; return true; });
    store.db.kvGet.mockImplementation(async (namespace, key) => {
      if (!retried) throw new Error("cached open failure");
      return store.values.get(namespace + ":" + key) ?? null;
    });
    await open(vi.fn(), store);
    expect(retry).not.toHaveBeenCalled(); expect(screen.getByRole("alert").textContent).toContain("기존 저장값은 그대로");
    fireEvent.click(screen.getByRole("button", { name: "저장한 흐름 다시 불러오기" })); await ready();
    expect(retry).toHaveBeenCalledOnce(); expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "현재 흐름 저장" })).toHaveProperty("disabled", false);
    expect(store.db.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("가져온 JSON은 검증 후 초안에만 반영하고 잘못된 파일은 기존 초안을 보존한다", async () => {
    const { db } = await open();
    const imported = { ...createMotionWorkflow(), title: "가져온 장면" };
    importFile(async () => serializeMotionWorkflow(imported));
    await waitFor(() => expect(fieldValue("흐름 제목")).toBe("가져온 장면"));
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    importFile(async () => "{invalid");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("JSON"));
    expect(fieldValue("흐름 제목")).toBe("가져온 장면");
  });

  it("작품 전환 전에 시작한 파일 읽기가 새 작품 초안을 덮지 않는다", async () => {
    let finish: ((text: string) => void) | undefined;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    const { view, repository } = await open();
    importFile(() => pending);
    await repository.save({ ...scope, projectId: "next-project" }, { ...createMotionWorkflow(), title: "다른 작품 흐름" }, null);
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="next-project" onPrepare={vi.fn()} repository={repository} />);
    await act(async () => { finish?.(serializeMotionWorkflow({ ...createMotionWorkflow(), title: "이전 작품 파일" })); await pending; });
    await waitFor(() => expect(fieldValue("흐름 제목")).toBe("다른 작품 흐름"));
  });

  it("새 원본의 실제 자산 ID를 입력하기 전에는 저장을 허용하지 않는다", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "단계 추가" }));
    expect(fieldValue("원본 자산 ID")).toBe("");
    const save = screen.getByRole("button", { name: "현재 흐름 저장" });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("원본 자산 ID"), { target: { value: "asset:local-frame" } });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(false);
  });

  it("이전 localStorage는 명시 가져오기 전에는 읽지 않고 가져온 뒤에도 원문을 보존한다", async () => {
    const store = fixture(); const canonical = { ...createMotionWorkflow(), title: "현재 저장본" };
    await store.repository.save(scope, canonical, null);
    const key = motionWorkflowStorageKey(scope.ownerId, scope.projectId);
    const raw = serializeMotionWorkflow({ ...createMotionWorkflow(), title: "이전 저장본" }); localStorage.setItem(key, raw);
    const read = vi.spyOn(Storage.prototype, "getItem"); const write = vi.spyOn(Storage.prototype, "setItem");
    await open(vi.fn(), store);
    expect(fieldValue("흐름 제목")).toBe("현재 저장본"); expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이전 기기 저장본 가져오기" }));
    expect(read).toHaveBeenCalledExactlyOnceWith(key); expect(write).not.toHaveBeenCalled();
    expect(fieldValue("흐름 제목")).toBe("이전 저장본");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
    expect((await store.repository.load(scope))?.value.title).toBe("현재 저장본");
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" })); await ready();
    expect((await store.repository.load(scope))?.value.title).toBe("이전 저장본");
    expect(localStorage.getItem(key)).toBe(raw); expect(write).not.toHaveBeenCalled();
  });

  it("잘못된 이전 저장본은 자동으로 복원하지 않고 명시 가져오기 실패 시 현재 초안을 지킨다", async () => {
    const key = motionWorkflowStorageKey(scope.ownerId, scope.projectId); localStorage.setItem(key, "{damaged");
    const { db } = await open(); expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "내 초안" } });
    fireEvent.click(screen.getByRole("button", { name: "이전 기기 저장본 가져오기" }));
    expect(screen.getByRole("alert").textContent).toContain("JSON"); expect(fieldValue("흐름 제목")).toBe("내 초안");
    expect(localStorage.getItem(key)).toBe("{damaged"); expect(db.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("SQLite 초기 읽기 동안 저장을 막고 이전 계정의 늦은 응답은 적용하지 않는다", async () => {
    const store = fixture(); const pending = deferred<MotionWorkflowSaved | null>();
    const previous = { ...createMotionWorkflow(), title: "이전 계정 흐름" };
    const receipt = await store.repository.save(scope, previous, null);
    await store.repository.save({ ...scope, ownerId: "next-owner" }, { ...createMotionWorkflow(), title: "새 계정 흐름" }, null);
    const load = vi.spyOn(store.repository, "load").mockImplementationOnce(() => pending.promise);
    const view = render(<MotionWorkflowPanel {...scope} onPrepare={vi.fn()} repository={store.repository} />);
    const save = screen.getByRole("button", { name: "현재 흐름 저장" });
    expect(save instanceof HTMLButtonElement && save.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("읽고 검증");
    const signal = load.mock.calls[0]?.[1];
    view.rerender(<MotionWorkflowPanel ownerId="next-owner" projectId="project" onPrepare={vi.fn()} repository={store.repository} />);
    await ready(); expect(signal?.aborted).toBe(true); expect(fieldValue("흐름 제목")).toBe("새 계정 흐름");
    await act(async () => { pending.resolve({ ...receipt, value: previous }); await pending.promise; });
    expect(fieldValue("흐름 제목")).toBe("새 계정 흐름"); expect(screen.queryByRole("alert")).toBeNull();
  });

  it("저장 응답을 기다리는 동안의 새 편집을 지우거나 저장 완료로 표시하지 않는다", async () => {
    const { repository } = await open(); const response = deferred<void>(); const committed = deferred<void>();
    const save = repository.save.bind(repository);
    vi.spyOn(repository, "save").mockImplementationOnce(async (...args) => {
      const receipt = await save(...args); committed.resolve(); await response.promise; return receipt;
    });
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "저장 시작본" } });
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" }));
    await act(async () => { await committed.promise; });
    const title = screen.getByLabelText("흐름 제목"); expect(title instanceof HTMLInputElement && title.disabled).toBe(false);
    fireEvent.change(title, { target: { value: "뒤이어 편집한 초안" } });
    await act(async () => { response.resolve(); await response.promise; }); await ready();
    expect(fieldValue("흐름 제목")).toBe("뒤이어 편집한 초안");
    expect((await repository.load(scope))?.value.title).toBe("저장 시작본");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("그 뒤에 편집한 내용");
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" })); await ready();
    expect((await repository.load(scope))?.value.title).toBe("뒤이어 편집한 초안");
    expect(screen.getByText("현재 흐름을 저장했어요.")).toBeTruthy();
  });

  it("다른 탭에서 저장한 revision을 덮어쓰지 않고 현재 편집을 남긴다", async () => {
    const { repository } = await open();
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "이 화면 초안" } });
    await repository.save(scope, { ...createMotionWorkflow(), title: "다른 탭 저장본" }, null);
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" })); await ready();
    expect(screen.getByRole("alert").textContent).toContain("다른 화면");
    expect(fieldValue("흐름 제목")).toBe("이 화면 초안");
    expect((await repository.load(scope))?.value.title).toBe("다른 탭 저장본");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
  });

  it("이전 작품에서 시작한 저장 응답은 새 작품의 미저장 초안 상태를 바꾸지 않는다", async () => {
    const { repository, view } = await open(); const response = deferred<void>(); const committed = deferred<void>();
    const originalSave = repository.save.bind(repository);
    const save = vi.spyOn(repository, "save").mockImplementationOnce(async (...args) => {
      const receipt = await originalSave(...args); committed.resolve(); await response.promise; return receipt;
    });
    fireEvent.click(screen.getByRole("button", { name: "현재 흐름 저장" })); await act(async () => { await committed.promise; });
    const signal = save.mock.calls[0]?.[3];
    view.rerender(<MotionWorkflowPanel ownerId="owner" projectId="next-project" onPrepare={vi.fn()} repository={repository} />);
    await ready(); expect(signal?.aborted).toBe(true);
    fireEvent.change(screen.getByLabelText("흐름 제목"), { target: { value: "새 작품 초안" } });
    await act(async () => { response.resolve(); await response.promise; });
    expect(fieldValue("흐름 제목")).toBe("새 작품 초안");
    expect(screen.getByText("저장하지 않은 변경이 있어요.")).toBeTruthy();
    expect(await repository.load({ ...scope, projectId: "next-project" })).toBeNull();
  });
});

describe("저장한 흐름의 단계 연결", () => {
  it("연속 실행은 각 단계 확인 뒤에만 시작하고 탭을 떠나면 승인을 해제한다", async () => {
    const { repository } = fixture();
    const graph = createMotionWorkflow();
    graph.nodes.splice(2, 0, { id: "scale", kind: "edit", label: "선명화", media: "video", operation: "upscale" });
    graph.edges = graph.edges.filter((edge) => edge.to !== "output");
    graph.edges.push({ id: "motion-to-scale", from: "motion", to: "scale", input: "source" },
      { id: "scale-to-output", from: "scale", to: "output", input: "source" });
    await repository.save(scope, graph, null);
    const apiKey = "fixture-not-a-real-key";
    const jobScope = motionScope(scope.ownerId, scope.projectId, apiKey);
    const manager = createMotionProductionManager({ ownerId: scope.ownerId, scope: jobScope, apiKey, isCurrent: () => true });
    const state = { ready: true, busy: false, jobs: [], error: "" };
    vi.spyOn(manager, "getSnapshot").mockReturnValue(state);
    const accepted = deferred<void>();
    const start = vi.spyOn(manager, "start").mockImplementation(() => accepted.promise);
    const runtime: MotionProductionRuntime = {
      ...scope, apiKey, setApiKey: vi.fn(), connectionRevision: 1, scope: jobScope, manager, state,
      references: [], referencesReady: true, referencesError: "", current: () => true,
      readWorkflowState: async () => ({ scope: jobScope, jobs: [], references: [] }),
      bindWorkflowReference: vi.fn(), refresh: async () => undefined,
    };
    render(<div role="tabpanel"><MotionProductionContext.Provider value={runtime}>
      <MotionWorkflowPanel {...scope} onPrepare={vi.fn()} repository={repository} />
    </MotionProductionContext.Provider></div>);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "연속 실행 검토" }));
    const run = await screen.findByRole("button", { name: "승인한 순서로 실행" });
    expect(screen.getByText("신규 유료 요청 상한 · 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "1단계 비용 승인" }));
    expect(run.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "2단계 비용 승인" }));
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(run);
    await waitFor(() => expect(start).toHaveBeenCalledOnce());
    const tab = screen.getByRole("tabpanel");
    tab.hidden = true;
    await waitFor(() => expect(start.mock.calls[0]?.[0].signal?.aborted).toBe(true));
    await act(async () => { accepted.resolve(); await accepted.promise; });
    tab.hidden = false;
    expect(await screen.findByText(/연속 실행을 중지했어요/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "연속 실행 검토" }));
    expect((await screen.findByRole("button", { name: "승인한 순서로 실행" })).hasAttribute("disabled")).toBe(true);
    expect(start).toHaveBeenCalledOnce();
  });

  it.each(["same", "new-revision"])("기기 저장본과 별개로 계정·작품의 원래 저장 버전만 전송한다 · %s", async (version) => {
    const { repository } = fixture();
    const graph = createMotionWorkflow();
    const saved = await repository.save(scope, graph, null);
    localStorage.setItem(motionWorkflowStorageKey(scope.ownerId, scope.projectId), "손상된 이전 저장본");
    const key = "fixture-not-a-real-key";
    const jobScope = motionScope(scope.ownerId, scope.projectId, key);
    const bind = vi.fn(async () => undefined);
    const runtime: MotionProductionRuntime = {
      ...scope, apiKey: key, setApiKey: vi.fn(), connectionRevision: 1, scope: jobScope,
      manager: createMotionProductionManager({ ownerId: scope.ownerId, scope: jobScope, apiKey: key, isCurrent: () => true }),
      state: { ready: true, busy: false, jobs: [], error: "" },
      references: [], referencesReady: true, referencesError: "", current: () => true,
      readWorkflowState: async () => ({ scope: jobScope, jobs: [], references: [] }),
      bindWorkflowReference: bind, refresh: async () => undefined,
    };
    const onPrepare = vi.fn<(request: MotionWorkflowRequest) => void>();
    render(<MotionProductionContext.Provider value={runtime}>
      <MotionWorkflowPanel {...scope} onPrepare={onPrepare} repository={repository} />
    </MotionProductionContext.Provider>);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "선택 경로 계획" }));
    fireEvent.click(screen.getByRole("button", { name: "영상 생성 · 저장한 흐름으로 실행 준비" }));
    await waitFor(() => expect(onPrepare).toHaveBeenCalledOnce());
    const prepared = onPrepare.mock.calls[0]?.[0].execution;
    if (!prepared) throw new Error("단계 실행 정보가 없어요.");
    expect(bind).not.toHaveBeenCalled();
    const operation = "text-to-video";
    const payload = buildMotionPayload(operation, { ...initialMotionFields(operation), ...prepared.fields });
    const now = new Date().toISOString();
    const job: MotionJob = { id: crypto.randomUUID(), scope: jobScope, operation, kind: "video",
      payload, fingerprint: motionInputFingerprint(operation, payload), state: "submission-unknown", createdAt: now, updatedAt: now };
    if (version === "new-revision") {
      await repository.save(scope, graph, saved.revision);
      await expect(prepared.beforeSubmit(job)).rejects.toThrow("흐름");
      expect(bind).not.toHaveBeenCalled();
    } else {
      await prepared.beforeSubmit(job);
      expect(bind).toHaveBeenCalledWith(expect.objectContaining({ workflowId: graph.id, jobId: job.id }));
    }
  });
});
