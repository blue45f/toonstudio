// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { StrictMode, type ChangeEvent } from "react";
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LaunchParamsLike } from "@/shared/lib/pwa-file-launch-queue";

import { studioAutosaveKey } from "../studio-autosave";
import { StudioImportHandoffHost } from "../studio-cuttoon-editor/StudioImportHandoffHost";
import { studioDocumentPersistenceWorkId } from "../studio-document-persistence-scope";
import { consumeStudioImportHandoff, STUDIO_IMPORT_HANDOFF_QUERY_KEY } from "../studio-import-handoff";
import { resolveStudioRoute } from "../studio-router/studio-route-manifest";
import { resolveStudioRouterCanonicalHref } from "../studio-router/studio-router-canonical-href";
import { createStudioProject, readStudioProjectLibrary } from "../studio-project-library-store";
import { registerStudioUpdateSafetySource } from "../studio-update-safety";
import { parseStudioWorkspaceRoute } from "../studio-workspace-route";
import { StudioImportIntake } from "./StudioImportIntake";
import { StudioPwaFileOpenNotice } from "./StudioPwaFileOpenNotice";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => null,
  useSession: () => ({ data: null, ready: true }),
}));

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function StudioCanvasLocationProbe() {
  const location = useLocation();
  return <output aria-label="편집기 주소">{`${location.pathname}${location.search}`}</output>;
}

it("원본 .clip은 편집 가능한 요소로 바꿔 가져오되 손실 확인과 원본 별도 보관을 먼저 안내한다", async () => {
  const view = render(
    <MemoryRouter initialEntries={["/studio/import"]}>
      <Routes>
        <Route path="/studio/import" element={<StudioImportIntake locale="ko" />} />
        <Route path="/studio/canvas" element={<StudioCanvasLocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  const input = view.getByLabelText("파일 선택");
  const clip = new File(["original"], "episode.CLIP", { type: "image/png" });
  fireEvent.change(input, { target: { files: [clip] } });

  // #3090부터 .clip은 막지 않고 편집 가능한 Studio 요소로 바꾼다. 가져오기 전에 손실을 확인하게 하고,
  // 원본 .clip 파일은 프로젝트에 남지 않는다고 먼저 알린다.
  expect(view.queryByText("가져오기 차단")).toBeNull();
  expect(view.getByText("변환 내용 확인 필요")).toBeTruthy();
  expect(view.getByText(/원본 \.clip 파일은 프로젝트에 보관되지 않으니 따로 보관하세요/u)).toBeTruthy();
  expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(false);

  fireEvent.change(input, { target: { files: [new File(["copy"], "episode.psd")] } });
  expect(view.queryByText(/원본 \.clip 파일은 프로젝트에 보관되지 않으니/u)).toBeNull();
  expect(view.getByRole("button", { name: "편집기에서 가져오기" }).hasAttribute("disabled")).toBe(false);

  // 안내만 하고 막다른 길이 되지 않도록, 실제로 편집기의 교환 문서 가져오기로 파일을 한 번 넘긴다.
  fireEvent.change(input, { target: { files: [clip] } });
  fireEvent.click(view.getByRole("button", { name: "편집기에서 가져오기" }));
  const editorHref = await view.findByLabelText("편집기 주소");
  const token = new URL(editorHref.textContent ?? "", "https://toonstudio.test").searchParams.get(STUDIO_IMPORT_HANDOFF_QUERY_KEY);
  expect(token).toBeTruthy();
  const handoff = consumeStudioImportHandoff(token ?? "");
  expect(handoff?.target).toBe("interchange");
  expect(handoff?.file).toBe(clip);
});

describe("StudioImportIntake open failure recovery", () => {
  it("preserves existing saved projects, disables repeat restore on the failed file, and exposes recovery open paths", async () => {
    const existing = createStudioProject(window.localStorage, {
      title: "보존할 기존 웹툰",
      kind: "webtoon",
      templateId: "webtoon-vertical",
    });

    const view = render(
      <MemoryRouter initialEntries={["/studio/import"]}>
        <StudioImportIntake locale="ko" />
      </MemoryRouter>,
    );

    const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    const corruptPackage = new File(["not-a-valid-zip"], "broken-future.toonstudio", {
      type: "application/vnd.toonstudio.project+zip",
    });
    fireEvent.change(input, { target: { files: [corruptPackage] } });

    const restoreButton = view.getByRole("button", { name: /프로젝트 복원/u }) as HTMLButtonElement;
    expect(restoreButton.disabled).toBe(false);
    fireEvent.click(restoreButton);

    const alert = await waitFor(() => view.getByRole("alert"));
    expect(alert.textContent).toContain("기존에 저장된 내 작업과 원고는 변경되지 않았어요");
    expect(restoreButton.disabled).toBe(true);
    expect(view.getByRole("button", { name: /다른 호환 파일 선택/u })).toBeTruthy();
    expect(view.getByRole("link", { name: /내 작업 열기/u }).getAttribute("href")).toBe("/studio");
    expect(view.getByRole("link", { name: /새 작품 시작/u }).getAttribute("href")).toBe("/studio/new");

    fireEvent.change(input, { target: { files: [] } });
    expect(view.getByRole("alert")).toBe(alert);
    expect(restoreButton.disabled).toBe(true);
    fireEvent.change(input, { target: { files: [new File(["original"], "scan.ora")] } });
    expect(view.queryByRole("alert")).toBeNull();
    expect((view.getByRole("button", { name: "편집기에서 가져오기" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input, { target: { files: [new File(["original"], "scan.psd")] } });
    expect(view.getByText("레이어 · 그룹 · 마스크 · 호환되는 텍스트", { exact: true })).toBeTruthy();
    expect(view.getByText("지원하지 않는 스마트 필터 · 일부 혼합 모드", { exact: true })).toBeTruthy();
    expect(view.getByText("원본 파일은 가져오기 기록과 연결돼요.", { exact: true })).toBeTruthy();

    const afterProjects = readStudioProjectLibrary(window.localStorage).projects;
    expect(afterProjects).toHaveLength(1);
    expect(afterProjects[0]?.id).toBe(existing.id);
    expect(afterProjects[0]?.title).toBe("보존할 기존 웹툰");
  });
});

function FixtureDraftEditor({ onInterchange }: { onInterchange: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const location = useLocation();
  const route = resolveStudioRoute(location);
  if (route.kind !== "editor") return null;
  const canonical = resolveStudioRouterCanonicalHref(route, location.search);
  if (canonical !== `${location.pathname}${location.search}`) return <Navigate to={canonical} replace />;
  return <StudioImportHandoffHost
    workspaceReady
    brushPackImporting={false}
    collaborationDocumentLocked={false}
    interchangeImportBusy={false}
    projectArchiveBusy={false}
    psdImportBusy={false}
    onImage={vi.fn()}
    onBrushPack={vi.fn()}
    onInterchange={onInterchange}
    onProjectJson={vi.fn()}
    onPsd={vi.fn()}
  />;
}

it("현재 원고가 안전할 때만 검토 화면으로 이동하고 파일을 확인 후 한 번 전달한다", async () => {
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  const setConsumer = vi.fn((consumer: typeof receive) => { receive = consumer; });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/studio/canvas");
  vi.stubGlobal("launchQueue", { setConsumer });
  const file = new File(["original"], "from-device.ora");
  const getFile = vi.fn(async () => file);
  const readUnsupported = vi.fn(async () => new File([], "legacy.toon"));
  const openFile = vi.fn((event: ChangeEvent<HTMLInputElement>) => {
    const workspace = parseStudioWorkspaceRoute(window.location);
    if (!workspace.valid) throw new Error("Studio draft route was not valid.");
    const workId = studioDocumentPersistenceWorkId({ ...workspace, remixId: workspace.remixSourceWorkId });
    window.localStorage.setItem(studioAutosaveKey({ workId }), event.target.files?.[0]?.name ?? "");
  });
  const currentDraftKey = studioAutosaveKey({ userId: null, workId: null });
  window.localStorage.setItem(currentDraftKey, "existing clean canvas");
  let safe = false;
  let unregister: () => void = () => undefined;

  try {
    const view = render(
      <StrictMode>
        <BrowserRouter>
          <Routes>
            <Route path="/studio/canvas" element={<p>기존 원고</p>} />
            <Route path="/studio/import" element={<StudioImportIntake locale="ko" />} />
            <Route path="/studio/draft/:draftId" element={<FixtureDraftEditor onInterchange={openFile} />} />
          </Routes>
          <StudioPwaFileOpenNotice />
        </BrowserRouter>
      </StrictMode>,
    );
    expect(setConsumer).toHaveBeenCalledOnce();
    await act(async () => receive({ files: [
      { name: file.name, getFile },
      { name: "legacy.toon", getFile: readUnsupported },
    ] }));
    expect(getFile).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.queryByText("운영체제에서 받은 파일", { selector: "h3" })).toBeNull();

    unregister = registerStudioUpdateSafetySource("intake-test", () => (
      safe ? { safe } : { safe, reason: "unsaved-work" }
    ));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.queryByText("운영체제에서 받은 파일", { selector: "h3" })).toBeNull();
    expect(getFile).not.toHaveBeenCalled();
    safe = true;
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.getByText("운영체제에서 받은 파일", { selector: "h3" })).toBeTruthy();
    expect(view.getByText("legacy.toon")).toBeTruthy();
    const filePicker = view.getByLabelText("파일 선택").closest("label");
    expect(filePicker?.classList.contains("bg-accent")).toBe(true);
    expect(getFile).not.toHaveBeenCalled();
    expect(readUnsupported).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    const proceed = await view.findByRole("button", { name: "새 작업으로 열기" });
    expect(view.getByText("레이어 · 그룹 · 기본 혼합 모드", { exact: true })).toBeTruthy();
    expect(filePicker?.classList.contains("bg-accent")).toBe(false);
    expect(filePicker?.classList.contains("border-line-strong")).toBe(true);
    expect(proceed.classList.contains("bg-accent")).toBe(true);
    expect(document.activeElement?.tagName).toBe("ARTICLE");
    expect(getFile).toHaveBeenCalledOnce();
    fireEvent.click(view.getByRole("button", { name: "닫기" }));
    fireEvent.click(proceed);
    await waitFor(() => expect(openFile).toHaveBeenCalledOnce());
    expect(openFile.mock.calls[0]?.[0].target.files?.[0]).toBe(file);
    expect(window.location.pathname).toMatch(/^\/studio\/draft\//u);
    expect(window.localStorage.getItem(currentDraftKey)).toBe("existing clean canvas");
    expect(readUnsupported).not.toHaveBeenCalled();
  } finally {
    unregister();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("일반 페이지에 도착한 파일은 이름만 알리고 Studio에서 파일을 다시 선택하게 한다", async () => {
  vi.resetModules();
  const [{ StudioPwaFileOpenNotice: Notice }, { getStudioPwaInboxFiles }] = await Promise.all([
    import("./StudioPwaFileOpenNotice"),
    import("./studio-pwa-file-inbox"),
  ]);
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  const setConsumer = vi.fn((consumer: typeof receive) => { receive = consumer; });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/library");
  vi.stubGlobal("launchQueue", { setConsumer });
  const getFile = vi.fn(async () => new File(["original"], "from-library.psd"));

  try {
    const view = render(<BrowserRouter><Notice /></BrowserRouter>);
    await act(async () => receive({ files: [{ name: "from-library.psd", getFile }] }));
    expect(view.getByRole("status").textContent).toContain("from-library.psd");
    expect(view.getByRole("link", { name: "Studio에서 파일 선택" }).getAttribute("href")).toBe("/studio/import");
    expect(view.queryByRole("button", { name: "파일 검토" })).toBeNull();
    const receipt = getStudioPwaInboxFiles()[0];
    expect(receipt?.kind).toBe("manual");
    expect(receipt).not.toHaveProperty("file");
    expect(window.location.pathname).toBe("/library");
    expect(getFile).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "닫기" }));
    expect(getStudioPwaInboxFiles()).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("검토하거나 읽는 동안 파일 수신 기한이 지나면 이름과 열기 동작을 제거한다", async () => {
  vi.resetModules();
  const [{ StudioImportIntake: Intake }, { StudioPwaFileOpenNotice: Notice }] = await Promise.all([
    import("./StudioImportIntake"), import("./StudioPwaFileOpenNotice"),
  ]);
  vi.useFakeTimers();
  const reviewTtl = 5 * 60 * 1000;
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  vi.stubGlobal("launchQueue", { setConsumer: (consumer: typeof receive) => { receive = consumer; } });
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.history.replaceState(null, "", "/studio/import");

  try {
    const view = render(<BrowserRouter><Intake locale="ko" /><Notice /></BrowserRouter>);
    const file = new File(["original"], "reviewed.ora");
    await act(async () => receive({ files: [{ name: file.name, getFile: async () => file }] }));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    await act(async () => undefined);
    expect(view.getByText(file.name, { exact: true })).toBeTruthy();
    expect(view.getByRole("button", { name: "새 작업으로 열기" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(reviewTtl));
    expect(view.queryByText(file.name, { exact: true })).toBeNull();
    expect(view.queryByRole("button", { name: "새 작업으로 열기" })).toBeNull();
    expect(view.getByRole("alert").textContent).toContain("파일을 다시 선택해 주세요");
    expect(document.activeElement).toBe(view.getByLabelText("파일 선택"));

    const lateFile = new File(["original"], "late.ora");
    const late = Promise.withResolvers<File>();
    await act(async () => receive({ files: [{ name: lateFile.name, getFile: () => late.promise }] }));
    fireEvent.click(view.getByRole("button", { name: "파일 검토" }));
    expect(view.getByRole("button", { name: "읽는 중…" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(reviewTtl));
    expect(view.queryByRole("button", { name: "읽는 중…" })).toBeNull();
    expect(view.getByRole("alert").textContent).toContain("파일을 다시 선택해 주세요");
    await act(async () => late.resolve(lateFile));
    expect(view.queryByText(lateFile.name, { exact: true })).toBeNull();
    expect(view.queryByRole("button", { name: "새 작업으로 열기" })).toBeNull();
  } finally {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});

it("파일 검토에서 원래 원고 주소로 한 번만 돌아가고 계정이 바뀌면 복귀를 폐기한다", async () => {
  vi.resetModules();
  const [{ StudioImportIntake: Intake }, { StudioPwaFileOpenNotice: Notice }, safety, auth] = await Promise.all([
    import("./StudioImportIntake"),
    import("./StudioPwaFileOpenNotice"),
    import("../studio-update-safety"),
    import("@/domains/auth/public/session/auth-session-state"),
  ]);
  const previousPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const canvasPath = "/studio/canvas?panel=blue%2Bpaper#current-cut";
  window.history.replaceState(null, "", canvasPath);
  let receive: (params: LaunchParamsLike) => void | Promise<void> = () => undefined;
  vi.stubGlobal("launchQueue", { setConsumer: (consumer: typeof receive) => { receive = consumer; } });
  const unregister = safety.registerStudioUpdateSafetySource("return-receipt-test", () => ({ safe: true }));
  const path = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

  try {
    vi.useFakeTimers();
    const view = render(
      <BrowserRouter>
        <Routes>
          <Route path="/studio/canvas" element={<h1>원래 원고</h1>} />
          <Route path="/studio/import" element={<Intake locale="ko" />} />
        </Routes>
        <Notice />
      </BrowserRouter>,
    );
    const deliver = async (name: string) => act(async () => receive({
      files: [{ name, getFile: async () => new File(["original"], name) }],
    }));
    const backToCanvas = () => view.queryByRole("button", { name: "원고로 돌아가기" });
    const openReceipt = () => fireEvent.click(view.getByRole("button", { name: "파일 검토" }));

    await deliver("return-fixture.ora");
    openReceipt();
    expect(path()).toBe("/studio/import");
    expect(window.history.state.usr).toEqual({ studioPwaReturn: expect.stringMatching(/^[\da-f-]{36}$/u) });
    const returnAction = backToCanvas();
    expect(returnAction).toBeTruthy();
    act(() => vi.advanceTimersByTime(5 * 60 * 1000));
    expect(view.queryByText("return-fixture.ora")).toBeNull();
    expect(backToCanvas()).toBe(returnAction);
    vi.useRealTimers();

    fireEvent.click(view.getByRole("button", { name: "원고로 돌아가기" }));
    await waitFor(() => expect(path()).toBe(canvasPath));
    window.history.forward();
    await waitFor(() => expect(path()).toBe("/studio/import"));
    expect(backToCanvas()).toBeNull();

    window.history.back();
    await waitFor(() => expect(path()).toBe(canvasPath));
    await deliver("new-epoch-fixture.ora");
    openReceipt();
    expect(backToCanvas()).toBeTruthy();
    act(() => {
      auth.emitSession({ user: { id: "different-return-account" }, token: null });
      auth.emitSession(null);
    });
    expect(backToCanvas()).toBeNull();
  } finally {
    unregister();
    cleanup();
    auth.emitSession(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", previousPath);
  }
});
