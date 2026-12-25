// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { getActiveEditorStatusSlot, registerEditorStatusSlot, registerModalStatusSlot } from "@/shared/lib/modal-status-slot";

import { STUDIO_OFFLINE_AUTOMATION_EVENT } from "./studio-offline-automation";
import { StudioOfflinePanel } from "./StudioOfflinePanel";
import { StudioDrawingDocumentPopover } from "../studio-cuttoon-editor/StudioDrawingDocumentPopover";
import { StudioDrawingMobileDocumentSheet, type StudioDrawingMobileDocumentSheetSession } from "../studio-cuttoon-editor/StudioDrawingMobileDocumentSheet";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";

const runtime = vi.hoisted(() => ({
  inspect: vi.fn(),
  prepare: vi.fn(),
  persist: vi.fn(),
}));
const connection = vi.hoisted(() => ({
  current: {
    browserOnline: true,
    serverReachable: true,
    checking: false,
    mode: "online" as "online" | "reconnecting" | "server-unavailable" | "offline",
    serverAvailable: true,
    localOnly: false,
    lastCheckedAt: 1,
    consecutiveFailures: 0,
  },
}));
vi.mock("./studio-offline-client", () => ({
  inspectStudioOfflineDevice: runtime.inspect,
  prepareLoadedStudioOfflineResources: runtime.prepare,
  requestStudioPersistentStorage: runtime.persist,
}));
vi.mock("./use-studio-connectivity", () => ({
  useStudioConnectivity: () => connection.current,
}));
const device = {
  online: true,
  navigationFallback: false,
  supported: true,
  controlled: true,
  offlineReady: true,
  buildId: "build-1",
  persisted: false,
  usage: 10,
  quota: 100,
};
let releaseEditor: (() => void) | null = null;
let editorFixture: HTMLDivElement | null = null;

function mountEditorStatus(hidden = false) {
  const root = document.createElement("div"), button = document.createElement("button");
  const summary = document.createElement("span"), element = document.createElement("div");
  button.textContent = "저장 상태"; summary.id = "offline-editor-summary";
  button.setAttribute("aria-describedby", summary.id); button.append(summary); element.hidden = hidden;
  root.append(button, element); document.body.append(root); editorFixture = root;
  releaseEditor = registerEditorStatusSlot(element, summary);
  return { button, element, summary };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.clearAllMocks();
  vi.useRealTimers();
  connection.current = {
    browserOnline: true,
    serverReachable: true,
    checking: false,
    mode: "online",
    serverAvailable: true,
    localOnly: false,
    lastCheckedAt: 1,
    consecutiveFailures: 0,
  };
  runtime.inspect.mockResolvedValue(device);
  runtime.prepare.mockResolvedValue({
    schema: 1, buildId: "build-1", checked: 5, cached: 5,
    downloadedBytes: 20, missing: [], complete: true,
  });
  runtime.persist.mockResolvedValue(false);
});

afterEach(() => {
  cleanup();
  releaseEditor?.(); releaseEditor = null;
  editorFixture?.remove(); editorFixture = null;
  useI18n.setState({ lang: "ko" });
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "connection");
});
function openPanel() {
  const view = render(<StudioOfflinePanel />);
  const details = view.container.querySelector("details");
  if (details) details.open = true;
  return view;
}

function useServerUnavailable() {
  connection.current = {
    ...connection.current,
    serverReachable: false,
    mode: "server-unavailable",
    serverAvailable: false,
    localOnly: true,
  };
}

describe("automatic Studio offline mode", () => {
  it("does not render offline readiness UI during normal online operation", async () => {
    const view = openPanel();
    await act(async () => { await Promise.resolve(); });
    expect(view.container.querySelector('[data-studio-offline-panel="true"]')).toBeNull();
    expect(screen.queryByText(/오프라인 자동 준비/u)).toBeNull();
  });
  it("keeps the same Studio in local-only mode during a server outage", async () => {
    useServerUnavailable();
    openPanel();
    await screen.findByText("서버 장애 · 로컬 작업 중");
    expect(screen.getByText(/드로잉, 레이어 편집, 기기 자동 저장/u)).toBeTruthy();
    expect(screen.getByText(/온라인 AI는 연결이 돌아올 때까지 멈춰요/u)).toBeTruthy();
  });

  it("reflects automatic runtime readiness without starting a second preparation", async () => {
    useServerUnavailable();
    runtime.inspect.mockResolvedValue({ ...device, offlineReady: false });
    openPanel();
    await screen.findByText("서버 장애 · 로컬 작업 중");

    act(() => {
      window.dispatchEvent(new CustomEvent(STUDIO_OFFLINE_AUTOMATION_EVENT, {
        detail: {
          phase: "ready",
          message: "오프라인 앱 준비가 완료됐습니다.",
        },
      }));
    });

    expect(await screen.findByText("오프라인 앱 준비가 완료됐습니다.")).toBeTruthy();
    expect(runtime.prepare).not.toHaveBeenCalled();
  });

  it("distinguishes a cached Studio navigation from browser connectivity", async () => {
    runtime.inspect.mockResolvedValue({ ...device, navigationFallback: true });
    openPanel();
    await screen.findByText("저장된 스튜디오 · 로컬 작업 중");
    expect(screen.getByText(/서버 응답 대신 이 기기에 저장된 스튜디오 화면/u)).toBeTruthy();
  });
  it("keeps manual retry separate from manuscript durability", async () => {
    useServerUnavailable();
    runtime.inspect.mockResolvedValue({ ...device, offlineReady: false });
    openPanel();
    const button = await screen.findByRole("button", { name: "오프라인 준비 다시 시도" });
    fireEvent.click(button);
    expect(await screen.findByText(/편집 도구 5개/u)).toBeTruthy();
    expect(screen.getByText(/도구 준비는 원고 저장과 별개/u)).toBeTruthy();
  });

  it("does not report a partial cache as ready", async () => {
    useServerUnavailable();
    runtime.inspect.mockResolvedValue({ ...device, offlineReady: false });
    runtime.prepare.mockResolvedValue({
      schema: 1, buildId: "build-1", checked: 5, cached: 3,
      downloadedBytes: 20, missing: ["/assets/tool.js"], complete: false,
    });
    openPanel();
    const button = await screen.findByRole("button", { name: "오프라인 준비 다시 시도" });
    fireEvent.click(button);
    expect(await screen.findByText(/일부 도구는 연결이 필요/u)).toBeTruthy();
  });

  it("keeps an unsupported browser actionable with a backup explanation", async () => {
    useServerUnavailable();
    runtime.inspect.mockResolvedValue({
      ...device, supported: false, controlled: false, offlineReady: null,
    });
    openPanel();
    await screen.findByText(/오프라인 도구 준비가 시작될 때까지 연결/u);
    expect((screen.getByRole("button", { name: "오프라인 준비 다시 시도" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("reports persistence denial without implying cloud save", async () => {
    useServerUnavailable();
    openPanel();
    const button = await screen.findByRole("button", { name: "기기 보관 유지 요청" });
    fireEvent.click(button);
    expect(await screen.findByText(/로컬 자동 저장은 계속되지만/u)).toBeTruthy();
  });

  it("warns when local storage is nearly full without showing offline readiness copy", async () => {
    runtime.inspect.mockResolvedValue({ ...device, usage: 95 });
    openPanel();
    expect(await screen.findByText("저장 공간 부족 · 백업 권장")).toBeTruthy();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/오프라인 자동 준비/u)).toBeNull();
  });
});

it("연결 안내를 모바일 작업 메뉴 실측 높이 위에 두고 복구 조작을 보존한다", async () => {
  useServerUnavailable();
  openPanel();
  await screen.findByText("서버 장애 · 로컬 작업 중");
  const notice = screen.getByRole("complementary", { name: "스튜디오 연결 및 오프라인 작업 안내" });
  expect(notice.className).toContain("calc(var(--studio-mobile-dock-measured-height,0px)+0.75rem)");
  expect(screen.getByRole("button", { name: "기기 보관 유지 요청" })).toBeTruthy();
});

describe("간단한 그리기 원고 메뉴의 오프라인 준비", () => {
  it.each(["desktop","mobile"] as const)("%s 정상 연결에서도 원고 메뉴로 실제 준비 요청과 결과를 확인한다", async surface => {
    const baseline = mountEditorStatus(true);
    const session: StudioDrawingMobileDocumentSheetSession = {
      title: "오프라인 원고", saving:false,activePageIndex:0,studioMenubarActivePageLabel:"1페이지",uiDensityMode:"simple",
      studioMainMenuGroups:[],saveSyncStore:createStudioSaveSyncSignalStore(),setHistoryPanelOpen:vi.fn(),
      studioInspectorAsideHandlers:{setTitle:vi.fn()},
      studioMenubarContentHandlers:{handleSave:vi.fn(),setStudioUiDensity:vi.fn()},
    };
    render(<><StudioOfflinePanel/><div data-studio-editor="true">{surface==="desktop"
      ? <StudioDrawingDocumentPopover session={session} stages={[]} onTroubleshoot={vi.fn()}/>
      : <StudioDrawingMobileDocumentSheet session={session} pageLabel="1페이지" onOpenPages={vi.fn()} onTroubleshoot={vi.fn()}/>}</div></>);
    const title=screen.getByRole("button",{name:/오프라인 원고/u});
    fireEvent.click(title);
    const menu=surface==="desktop"?screen.getByRole("group",{name:"문서"}):screen.getByRole("dialog",{name:"원고 정보"});
    await waitFor(()=>expect(menu.contains(document.activeElement)).toBe(true));
    const details=menu.querySelector<HTMLDetailsElement>('[data-studio-document-offline-details="true"]');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(getActiveEditorStatusSlot()?.element).toBe(details?.querySelector('[data-studio-document-offline-content="true"]'));
    fireEvent.click(within(details!).getByText("오프라인 도구 준비"));
    expect(details?.open).toBe(true);
    const prepare=await within(details!).findByRole<HTMLButtonElement>("button",{name:"오프라인 준비 다시 확인"});
    await waitFor(()=>expect(prepare.disabled).toBe(false));
    prepare.focus();
    expect(document.activeElement).toBe(prepare);
    fireEvent.click(prepare);
    expect(document.activeElement).toBe(details?.querySelector("summary"));
    await within(details!).findByText("오프라인 전환 준비가 완료됐어요. 편집 도구 5개를 이 기기에서 확인했어요.");
    expect(runtime.prepare).toHaveBeenCalledOnce();
    expect(session.studioMenubarContentHandlers.handleSave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(details?.querySelector("summary"));
    fireEvent.keyDown(document.activeElement!,{key:"Escape"});
    await waitFor(()=>expect(menu.isConnected).toBe(false));
    expect(getActiveEditorStatusSlot()?.element).toBe(baseline.element);
    expect(document.activeElement).toBe(title);
  });
  it.each(["desktop", "mobile"] as const)("%s 원고 메뉴의 저장 공간 경고를 제목과 충돌하지 않는 자리로 옮긴다", async surface => {
    runtime.inspect.mockResolvedValue({ ...device, usage: 95 });
    const baseline = mountEditorStatus(true);
    const errors = vi.spyOn(console, "error");
    try {
      const session: StudioDrawingMobileDocumentSheetSession = {
        title: "오프라인 원고", saving: false, activePageIndex: 0, studioMenubarActivePageLabel: "1페이지", uiDensityMode: "simple",
        studioMainMenuGroups: [], saveSyncStore: createStudioSaveSyncSignalStore(), setHistoryPanelOpen: vi.fn(),
        studioInspectorAsideHandlers: { setTitle: vi.fn() },
        studioMenubarContentHandlers: { handleSave: vi.fn(), setStudioUiDensity: vi.fn() },
      };
      render(<><StudioOfflinePanel/><div data-studio-editor="true">{surface === "desktop"
        ? <StudioDrawingDocumentPopover session={session} stages={[]} onTroubleshoot={vi.fn()}/>
        : <StudioDrawingMobileDocumentSheet session={session} pageLabel="1페이지" onOpenPages={vi.fn()} onTroubleshoot={vi.fn()}/>}</div></>);
      const warning = "저장 공간 약 95% 사용 · 백업 필요";
      await within(baseline.summary).findByText(warning);
      const title = screen.getByRole("button", { name: /오프라인 원고/u });
      fireEvent.click(title);
      const menu = surface === "desktop" ? screen.getByRole("group", { name: "문서" }) : screen.getByRole("dialog", { name: "원고 정보" });
      const disclosure = menu.querySelector("[data-studio-document-offline-details] > summary");
      if (!disclosure) throw new Error("오프라인 도구 제목이 없습니다.");
      // The document disclosure owns an empty portal leaf, and the active mobile dialog
      // remains the higher-priority status surface so native inertness cannot hide the alert.
      await waitFor(() => expect(menu.querySelector('[role="alert"]')?.textContent).toBe(warning));
      const slot = getActiveEditorStatusSlot()?.summary;
      expect(slot).toBe(disclosure.querySelector('[data-studio-document-offline-summary="true"]'));
      if (surface === "desktop") expect(slot?.querySelector('[role="alert"]')?.textContent).toBe(warning);
      else expect(slot?.childElementCount).toBe(0);
      expect(disclosure.textContent).toContain("오프라인 도구 준비");
      expect(baseline.summary.textContent).toBe("");
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(errors.mock.calls.filter(([message]) => String(message).includes("Cannot use a ref on a React element as a container"))).toEqual([]);
      await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      await waitFor(() => expect(menu.isConnected).toBe(false));
      await within(baseline.summary).findByText(warning);
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("기존 저장 상태 안의 오프라인 준비", () => {
  it.each(["허용", "거부", "실패"] as const)("수동 보관 요청 %s 결과를 숨김 상세 밖의 한 알림으로 전달한다", async (result) => {
    if (result === "실패") runtime.persist.mockRejectedValueOnce(new Error("storage request failed"));
    else runtime.persist.mockResolvedValueOnce(result === "허용");
    const editor = mountEditorStatus();
    render(<StudioOfflinePanel />);
    const live = screen.getByRole("status");
    expect(live.textContent).toBe("");
    expect(editor.element.contains(live)).toBe(false);
    expect(editor.summary.contains(live)).toBe(false);
    const request = await screen.findByRole<HTMLButtonElement>("button", { name: "기기 보관 유지 요청" });
    await waitFor(() => expect(request.disabled).toBe(false));
    fireEvent.click(request);
    const expected = result === "허용" ? "기기 보관 유지 요청이 허용됐어요."
      : result === "거부" ? "기기 보관 유지 요청이 허용되지 않았어요." : "기기 보관 유지 요청에 실패했어요.";
    await waitFor(() => expect(live.textContent).toContain(expected));
    expect(screen.getAllByRole("status")).toEqual([live]);
    expect(editor.summary.textContent).toBe("");
    expect(editor.element.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(runtime.persist).toHaveBeenCalledTimes(1);
  });

  it("수동 도구 확인 성공은 상세를 닫아도 안내하며 저장 완료로 말하지 않는다", async () => {
    const report = { schema: 1, buildId: "build-1", checked: 5, cached: 5, downloadedBytes: 20, missing: [], complete: true };
    let complete: ((value: typeof report) => void) | undefined;
    const preparation = new Promise<typeof report>((resolve) => { complete = resolve; });
    runtime.prepare.mockReturnValueOnce(preparation);
    const editor = mountEditorStatus();
    render(<StudioOfflinePanel />);
    const live = screen.getByRole("status");
    const request = await screen.findByRole<HTMLButtonElement>("button", { name: "오프라인 준비 다시 확인" });
    await waitFor(() => expect(request.disabled).toBe(false));
    fireEvent.click(request);
    editor.element.hidden = true;
    const finish = complete;
    if (!finish) throw new Error("수동 준비 완료 콜백 누락");
    await act(async () => { finish(report); await preparation; });
    expect(live.textContent).toBe("오프라인 도구 확인을 마쳤어요. 원고 저장 완료와는 별개예요.");
    expect(live.closest("[hidden]")).toBeNull();
    expect(editor.summary.textContent).toBe("");
    expect(runtime.prepare).toHaveBeenCalledTimes(1);
  });

  it("자동 준비 완료와 실패는 수동 결과 채널을 갱신하지 않는다", async () => {
    const editor = mountEditorStatus();
    render(<StudioOfflinePanel />);
    const live = screen.getByRole("status");
    await act(async () => { await Promise.resolve(); });
    for (const phase of ["ready", "error"] as const) {
      act(() => { window.dispatchEvent(new CustomEvent(STUDIO_OFFLINE_AUTOMATION_EVENT, {
        detail: { phase, message: phase === "ready" ? "자동 준비 완료" : "자동 준비 실패" },
      })); });
      expect(live.textContent).toBe("");
    }
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(editor.summary.contains(screen.getByRole("alert"))).toBe(true);
    expect(editor.element.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(runtime.prepare).not.toHaveBeenCalled();
  });

  it("상단 상태가 있으면 캔버스 중복 안내 대신 상세에서 준비·백업·재시도를 제공한다", async () => {
    useServerUnavailable();
    const editor = mountEditorStatus();
    render(<StudioOfflinePanel />);
    const region = await screen.findByRole("region", { name: "연결 없이 작업할 준비" });
    expect(editor.element.contains(region)).toBe(true);
    expect(region.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(screen.queryByRole("complementary", { name: "스튜디오 연결 및 오프라인 작업 안내" })).toBeNull();
    expect(editor.summary.textContent).toBe("");
    fireEvent.click(await within(region).findByRole("button", { name: "오프라인 준비 다시 확인" }));
    expect(await within(region).findByText(/편집 도구 5개/u)).toBeTruthy();
    expect(runtime.prepare).toHaveBeenCalledTimes(1);
    expect(within(region).getByRole("button", { name: "기기 보관 유지 요청" })).toBeTruthy();
    expect(region.textContent).not.toMatch(/OPFS|SQLite|서비스 워커/u);
  });

  it("상세가 닫혀도 90% 저장 공간 경고는 같은 상단 버튼에 남긴다", async () => {
    runtime.inspect.mockResolvedValue({ ...device, usage: 95 });
    const editor = mountEditorStatus(true);
    render(<StudioOfflinePanel />);
    const warning = await screen.findByRole("alert");
    expect(editor.summary.contains(warning)).toBe(true);
    expect(warning.textContent).toContain("95%");
    expect(warning.textContent).toContain("백업 필요");
    expect(editor.button.getAttribute("aria-describedby")).toBe(editor.summary.id);
    expect(editor.button.querySelector("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "기기 보관 유지 요청" })).toBeNull();
    editor.element.hidden = false;
    expect(screen.getByRole("button", { name: "기기 보관 유지 요청" })).toBeTruthy();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(editor.element.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
  });

  it("상세를 열고 닫는 동안 진행 상태와 같은 준비 요청을 유지한다", async () => {
    useServerUnavailable();
    runtime.inspect.mockResolvedValueOnce({ ...device, offlineReady: false }).mockResolvedValue(device);
    const report = { schema: 1, buildId: "build-1", checked: 5, cached: 5, downloadedBytes: 20, missing: [], complete: true };
    let complete: ((value: typeof report) => void) | undefined;
    const preparation = new Promise<typeof report>((resolve) => { complete = resolve; });
    runtime.prepare.mockReturnValue(preparation);
    const editor = mountEditorStatus();
    render(<StudioOfflinePanel />);
    const retry = await screen.findByRole<HTMLButtonElement>("button", { name: "오프라인 준비 다시 시도" });
    await waitFor(() => expect(retry.disabled).toBe(false)); fireEvent.click(retry);
    expect(screen.getByRole("button", { name: "확인 중…" }).getAttribute("aria-busy")).toBe("true");
    editor.element.hidden = true; editor.element.hidden = false;
    expect(runtime.prepare).toHaveBeenCalledTimes(1);
    const finish = complete;
    if (!finish) throw new Error("준비 완료 콜백이 없습니다.");
    await act(async () => { finish(report); await preparation; });
    expect(await screen.findByText(/편집 도구 5개/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "오프라인 준비 다시 확인" })).toBeTruthy();
  });

  it("실제 준비 실패를 상단에 남기고 원문만 접으며 재시도·백업은 유지한다", async () => {
    useServerUnavailable(); runtime.inspect.mockResolvedValue({ ...device, offlineReady: false });
    runtime.prepare.mockRejectedValue(new Error("OPFS quota denied"));
    const editor = mountEditorStatus();
    const view = render(<StudioOfflinePanel />);
    const retry = await screen.findByRole<HTMLButtonElement>("button", { name: "오프라인 준비 다시 시도" });
    await waitFor(() => expect(retry.disabled).toBe(false)); fireEvent.click(retry);
    expect(await screen.findByText("오프라인 도구 준비 실패 · 다시 확인")).toBeTruthy();
    expect(editor.summary.querySelector('[role="alert"]')).toBeTruthy();
    expect(editor.element.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    const detail = editor.element.querySelector("details");
    expect(detail?.open).toBe(false); expect(detail?.textContent).toContain("OPFS quota denied");
    expect(screen.getByRole("button", { name: "오프라인 준비 다시 시도" })).toBeTruthy();
    expect(screen.getByText(/도구 준비는 원고 저장과 별개/u)).toBeTruthy();
    const release = releaseEditor;
    if (!release) throw new Error("등록된 상태 자리가 없습니다.");
    act(() => { release(); releaseEditor = null; });
    expect(await screen.findByRole("complementary", { name: "스튜디오 연결 및 오프라인 작업 안내" })).toBeTruthy();
    expect(screen.getByText("오프라인 도구 준비 실패 · 다시 확인")).toBeTruthy();
    expect(view.container.querySelector('p[role="status"][aria-live="polite"][aria-atomic="true"]')).toBeTruthy();
    expect(runtime.prepare).toHaveBeenCalledTimes(1);
  });

  it("영어에서도 저장 위치·오프라인 도구·백업을 쉬운 말로 구분한다", async () => {
    useI18n.setState({ lang: "en" }); useServerUnavailable(); mountEditorStatus();
    render(<StudioOfflinePanel />);
    const region = await screen.findByRole("region", { name: "Prepare to work without a connection" });
    expect(region.textContent).toContain("separate from manuscript saving");
    expect(within(region).getByRole("button", { name: "Request device-storage retention" })).toBeTruthy();
    expect(region.textContent).not.toMatch(/OPFS|SQLite|service worker/iu);
  });
});


describe("네이티브 대화상자 안의 오프라인 결과 알림", () => {
  it.each(["저장", "다른 도구"])("%s 화면이 열려도 준비 경고와 수동 결과를 한 번만 안에서 알린다", async (kind) => {
    runtime.inspect.mockResolvedValue({ ...device, usage: 95 });
    runtime.persist.mockResolvedValueOnce(true);
    const editor = mountEditorStatus();
    const view = render(<StudioOfflinePanel />);
    await screen.findByRole("alert");
    const otherHost = document.createElement("div");
    if (kind === "다른 도구") document.body.append(otherHost);
    const host = kind === "저장" ? editor.element : otherHost;
    let releaseModal = () => {};
    act(() => { releaseModal = registerModalStatusSlot(host); });
    try {
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(host.contains(screen.getByRole("alert"))).toBe(true);
      expect(editor.summary.textContent).toBe("");
      const request = screen.getByRole<HTMLButtonElement>("button", { name: "기기 보관 유지 요청" });
      await waitFor(() => expect(request.disabled).toBe(false));
      if (kind === "다른 도구") {
        // 다른 도구가 열렸을 때는 자동 경고만 확인하고 저장 조작은 실행하지 않는다.
        expect(host.contains(screen.getByRole("status"))).toBe(true);
      } else {
        fireEvent.click(request);
        await waitFor(() => expect(within(host).getByRole("status").textContent).toContain("기기 보관 유지 요청이 허용됐어요."));
        expect(screen.getAllByRole("status")).toHaveLength(1);
      }
      act(() => { releaseModal(); });
      expect(editor.summary.contains(screen.getByRole("alert"))).toBe(true);
      expect(editor.element.contains(screen.getByRole("status"))).toBe(false);
      if (kind === "저장") expect(screen.getByRole("status").textContent).toContain("원고 저장 완료는 별도로 확인해 주세요.");
    } finally {
      view.unmount(); releaseModal(); otherHost.remove();
    }
  });
});
