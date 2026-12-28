// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioAutosaveKey } from "../../studio-autosave";
import { studioDocumentPersistenceWorkId } from "../../project/document-persistence-scope";
import { studioDocumentHref } from "../../project/document-workspace";
import { registerEditorStatusSlot } from "@/shared/lib/modal-status-slot";
import { isStudioSourceHydrationPending } from "../../workspace/editor-scope";
import { createStudioProjectWithInitialDocument } from "../../project/project-creation";
import { readStudioProjectLibrary } from "../../project/project-library-store";
import { createInitialStudioProjectPlanning, writeStudioProjectPlanning } from "../../planning/studio-planning-store";
import { studioEpisodeDocumentHref } from "../../planning/studio-episode-document-handoff";
import { createPlotrDocumentFromTemplate } from "../../planning/story-beats/story-beat-device-store";
import { useStudioDocumentLayout } from "../studio-document-layout-context";
import { resolveStudioRoute } from "../studio-route-manifest";

import { StudioEditorRoute } from "./StudioEditorRoute";

import type { LegacyStudioEditorAdapterProps } from "../../studio-legacy-editor-adapter";

const observed = vi.hoisted(() => ({
  sources: [] as (string | null)[],
  nativeReads: vi.fn(),
  offlinePanelLoads: 0,
  offlineAutomationDetails: [] as unknown[],
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: { user: { id: "owner" } }, ready: true }),
}));
vi.mock("../../offline/studio-connectivity", () => ({
  startStudioConnectivityRuntime: () => () => undefined,
}));
vi.mock("../../offline/StudioOfflinePanel", () => {
  observed.offlinePanelLoads += 1;
  return {
    StudioOfflinePanel: () => {
      useEffect(() => {
        const listener = (event: Event) => {
          if (event instanceof CustomEvent) observed.offlineAutomationDetails.push(event.detail);
        };
        window.addEventListener("toonspectrum:studio-offline-automation", listener);
        return () => window.removeEventListener("toonspectrum:studio-offline-automation", listener);
      }, []);
      return <div data-testid="offline-panel" />;
    },
  };
});
vi.mock("../../planning/story-beats/story-native-editor-handoff", () => ({
  readStoryNativeHandoff: observed.nativeReads,
  verifyStoryHandoffImages: async () => undefined,
  storyHandoffOwner: () => "owner",
}));
vi.mock("../../studio-legacy-editor-adapter", () => ({
  LegacyStudioEditorAdapter: ({ studioRoute, renderEpisodeHandoff }: LegacyStudioEditorAdapterProps) => {
    const layout = useStudioDocumentLayout();
    const [ink, setInk] = useState(0);
    observed.sources.push(studioRoute.workId);
    const key = studioAutosaveKey({
      userId: "owner",
      workId: studioDocumentPersistenceWorkId(layout),
      remixId: layout.remixId,
    });
    return (
      <section
        data-testid="editor"
        data-source={studioRoute.workId ?? "local"}
        data-layout-source={layout.workId ?? "local"}
        data-recovery-key={key}
        data-pending={String(isStudioSourceHydrationPending(studioRoute.workId, studioRoute.remixSourceWorkId, false))}
      >
        {renderEpisodeHandoff?.({ pages: [], writable: false, apply: () => false })}
        <button type="button" onClick={() => setInk((value) => value + 1)}>draw</button>
        <output aria-label="ink">{ink}</output>
        <output aria-label="recovery">{localStorage.getItem(key)}</output>
      </section>
    );
  },
}));

function Harness() {
  const location = useLocation();
  const navigate = useNavigate();
  const resolution = resolveStudioRoute({ pathname: location.pathname, search: location.search });
  if (resolution.kind !== "editor") throw new Error(resolution.kind);
  return (
    <>
      <output aria-label="location">{`${location.pathname}${location.search}`}</output>
      <button type="button" onClick={() => {
        const params = new URLSearchParams(location.search);
        params.set("workspace", "image");
        navigate(`${location.pathname}?${params}`);
      }}>change workspace</button>
      <StudioEditorRoute resolution={resolution} />
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  observed.sources.length = 0;
  observed.nativeReads.mockReset();
  observed.offlineAutomationDetails.length = 0;
});
afterEach(cleanup);

function localFixture() {
  return createStudioProjectWithInitialDocument(localStorage, {
    title: "재현 원고", kind: "webtoon", createdAt: "2026-09-13T06:00:00.000Z",
  });
}

function open(href: string) {
  render(<MemoryRouter initialEntries={[href]}><Harness /></MemoryRouter>);
}

describe("StudioEditorRoute local-source integration", () => {
  it("등록된 로컬 원고는 실제 콘티 인계 소비자를 열고 읽기 전용 편집 권한을 유지한다", async () => {
    const { project, document, href } = localFixture();
    const token = crypto.randomUUID();
    const storyboard = createPlotrDocumentFromTemplate(project.id, "rofan");
    observed.nativeReads.mockResolvedValue({
      token, owner: "owner", projectId: project.id, documentId: document.id,
      createdAtIso: "2026-12-09T00:00:00.000Z", document: storyboard,
    });
    open(`${href}&storyHandoff=${token}`);
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.source).toBe("local");
    // 편집기 뒤에 인계 화면이 따로 열린다. 원본을 읽는 중에도 추가 버튼은 잠겨 있다.
    await act(() => vi.dynamicImportSettled());
    const handoff = within(await screen.findByTestId("story-native-handoff"));
    expect(await handoff.findByText(`${storyboard.title} · ${storyboard.cuts.length}컷`, { exact: false })).toBeTruthy();
    expect(observed.nativeReads).toHaveBeenCalledWith(token, project.id, document.id, "owner");
    expect(handoff.getByRole("button", { name: "기존 원고 뒤에 새 페이지 추가" })).toHaveProperty("disabled", true);
  });

  it("중복 인계 토큰이나 원격 원고 쿼리는 로컬 원본 인계의 권한을 열지 않는다", async () => {
    const { href } = localFixture();
    const token = crypto.randomUUID();
    open(`${href}&storyHandoff=${token}&storyHandoff=${token}`);
    await screen.findByTestId("editor");
    expect(screen.queryByTestId("story-native-handoff")).toBeNull();
    expect(observed.nativeReads).not.toHaveBeenCalled();
    cleanup();
    open(`/studio/work/remote-work/canvas?storyHandoff=${token}`);
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.source).toBe("remote-work");
    expect(screen.queryByTestId("story-native-handoff")).toBeNull();
    expect(observed.nativeReads).not.toHaveBeenCalled();
  });

  it("실제 인계 UI가 같은 원고의 여섯 샷을 읽고 작화 전환·재진입에도 회차와 복구본을 유지한다", async () => {
    const { project, document } = localFixture();
    const planning = createInitialStudioProjectPlanning(project.id);
    const plan = planning.plans[0];
    if (!plan) throw new Error("회차 기획이 필요합니다.");
    writeStudioProjectPlanning(localStorage, { ...planning, plans: [{ ...plan, turningPoints: ["발견", "이름", "추적", "대면", "수선", "귀가"] }] });
    const href = studioEpisodeDocumentHref(document, plan.episodeId, "storyboard");
    if (!href) throw new Error("기존 원고 경로가 필요합니다.");
    const key = studioAutosaveKey({ userId: "owner", workId: document.id });
    localStorage.setItem(key, "기존 여섯 페이지");
    open(href);
    await screen.findByTestId("editor");
    const summary = await screen.findByText(`1화 컷 계획 · ${document.title}`);
    fireEvent.click(summary);
    expect(await screen.findByText("작화 샷 계획 — 저장된 회차 기준")).toBeTruthy();
    expect(screen.getByText(/페이지를 자동 생성하거나 교체하지 않아요/u)).toBeTruthy();
    expect(screen.getByText(/샷 6개 · 예상 캔버스 높이/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "draw" }));
    fireEvent.click(screen.getByRole("link", { name: "이 회차 작화 시작하기" }));
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toContain("workspace=draw"));
    const currentHref = screen.getByLabelText("location").textContent;
    if (!currentHref) throw new Error("현재 경로가 필요합니다.");
    const route = new URL(currentHref, "https://example.test");
    expect(route.pathname).toBe(`/studio/p/${project.id}/d/${document.id}`);
    expect(route.searchParams.get("episode")).toBe(plan.episodeId);
    expect(screen.getByLabelText("ink").textContent).toBe("1");
    expect(localStorage.getItem(key)).toBe("기존 여섯 페이지");
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);

    cleanup();
    open(currentHref);
    await screen.findByTestId("editor");
    fireEvent.click(await screen.findByText(`1화 컷 계획 · ${document.title}`));
    expect(await screen.findByRole("link", { name: "이 회차 작화 시작하기" })).toBeTruthy();
    expect(screen.getByText(/샷 6개 · 예상 캔버스 높이/u)).toBeTruthy();
    expect(screen.getByLabelText("recovery").textContent).toBe("기존 여섯 페이지");
  });

  it("다른 프로젝트의 episode 쿼리는 원고를 바꾸거나 작화 인계 링크로 승인하지 않는다", async () => {
    const { project, document } = localFixture();
    const foreign = createInitialStudioProjectPlanning("다른-프로젝트");
    writeStudioProjectPlanning(localStorage, foreign);
    const foreignPlan = foreign.plans[0];
    if (!foreignPlan) throw new Error("다른 회차가 필요합니다.");
    const href = studioEpisodeDocumentHref(document, foreignPlan.episodeId, "storyboard");
    if (!href) throw new Error("기존 원고 경로가 필요합니다.");
    open(href);
    await screen.findByTestId("editor");
    fireEvent.click(await screen.findByText("회차 연결 확인 필요"));
    expect(await screen.findByText(/이 프로젝트의 회차와 기존 원고를 확인할 수 없어요/u)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "이 회차 작화 시작하기" })).toBeNull();
    expect(screen.getByLabelText("location").textContent).toContain(`/studio/p/${project.id}/d/${document.id}?`);
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
  });

  it("passes a local source to both layout and editor while retaining the stored recovery key", async () => {
    const { href, document } = localFixture();
    const originalKey = studioAutosaveKey({ userId: "owner", workId: document.id });
    localStorage.setItem(originalKey, "previously saved ink");
    open(`${href}&room=existing-room`);
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.source).toBe("local");
    expect(editor.dataset.layoutSource).toBe("local");
    expect(editor.dataset.pending).toBe("false");
    expect(editor.dataset.recoveryKey).toBe(originalKey);
    expect(screen.getByLabelText("recovery").textContent).toBe("previously saved ink");
    expect(observed.sources.every((source) => source === null)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "draw" }));
    fireEvent.click(screen.getByRole("button", { name: "change workspace" }));
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toContain("workspace=image"));
    expect(screen.getByLabelText("ink").textContent).toBe("1");
    expect(localStorage.getItem(originalKey)).toBe("previously saved ink");
  });

  it.each(["project", "document"])("redirects a legacy %s alias before any remote editor mounts", async (alias) => {
    const { project, document } = localFixture();
    open(`/studio/work/${alias === "project" ? project.id : document.id}/comic?room=existing-room`);
    const editor = await screen.findByTestId("editor");
    expect(screen.getByLabelText("location").textContent).toContain(`/studio/p/${project.id}/d/${document.id}`);
    expect(editor.dataset.source).toBe("local");
    expect(observed.sources).not.toHaveLength(0);
    expect(observed.sources.every((source) => source === null)).toBe(true);
  });

  it.each(["drawing-a", "drawing-b"])("keeps explicit draft %s in its isolated recovery slot", async (draftId) => {
    const key = studioAutosaveKey({ userId: "owner", workId: `draft:${draftId}` });
    localStorage.setItem(key, "draft-specific ink");
    open(studioDocumentHref({ draftId, workspace: "draw" }));
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.source).toBe("local");
    expect(editor.dataset.pending).toBe("false");
    expect(editor.dataset.recoveryKey).toBe(key);
    expect(screen.getByLabelText("recovery").textContent).toBe("draft-specific ink");
  });

  it("still requires remote hydration for a real server work", async () => {
    localFixture();
    open("/studio/work/real-server-work/canvas?room=existing-room");
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.source).toBe("real-server-work");
    expect(editor.dataset.layoutSource).toBe("real-server-work");
    expect(editor.dataset.pending).toBe("true");
  });

  it("정상 온라인 /studio/canvas 초기 진입에는 오프라인 패널을 마운트하지 않고, 경고 이벤트가 오면 마운트 뒤 이벤트를 재생한다", async () => {
    open("/studio/canvas");
    await screen.findByTestId("editor");
    expect(screen.queryByTestId("offline-panel")).toBeNull();

    // 최초 capability 확인 중의 미검증 reconnecting 상태는 패널을 미리 불러오지 않는다.
    act(() => {
      window.dispatchEvent(new CustomEvent("toonspectrum:studio-connectivity", {
        detail: { mode: "reconnecting", localOnly: false, lastCheckedAt: null },
      }));
    });
    expect(screen.queryByTestId("offline-panel")).toBeNull();

    const detail = { phase: "error", message: "자동 준비 실패" };
    act(() => {
      window.dispatchEvent(new CustomEvent("toonspectrum:studio-offline-automation", { detail }));
    });
    expect(await screen.findByTestId("offline-panel")).toBeTruthy();
    await waitFor(() => expect(observed.offlineAutomationDetails).toEqual([detail]));
  });

  it("편집기가 닫힌 저장 대화상자 안 상태 자리를 등록하면 클릭 없이도 오프라인 패널을 마운트한다", async () => {
    const dialog = document.createElement("dialog");
    dialog.hidden = true;
    const host = document.createElement("div");
    const summary = document.createElement("span");
    dialog.append(host);
    document.body.append(dialog, summary);
    let release: (() => void) | undefined;
    try {
      open("/studio/draft/compact-header-offline-status?language=ko");
      await screen.findByTestId("editor");
      expect(screen.queryByTestId("offline-panel")).toBeNull();
      act(() => {
        release = registerEditorStatusSlot(host, summary);
      });
      expect(await screen.findByTestId("offline-panel")).toBeTruthy();
    } finally {
      act(() => {
        release?.();
      });
      dialog.remove();
      summary.remove();
    }
  });
});
