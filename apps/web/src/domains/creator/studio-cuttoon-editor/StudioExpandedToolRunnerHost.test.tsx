// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  isStudioFreeLayerEditOpenDetail,
  STUDIO_FREE_LAYER_EDIT_OPEN_EVENT,
  takeStudioFreeLayerEditRequest,
} from "../ai/studio-free-image-layer-edit-request";
import { StudioExpandedToolRunnerHost } from "./StudioExpandedToolRunnerHost";
import { StudioLiveCanvasBridgeContext } from "./studio-live-canvas-bridge-context";
import {
  STUDIO_ECOSYSTEM_LAZY_ENTRIES,
  isDeferredEcosystemModule,
  loadEcosystemModule,
  type StudioEcosystemLoaderId,
} from "./studio-ecosystem-lazy-registry";
import { executeLiveEngineSample } from "./studio-expanded-tool-engine-runner";
import {
  STUDIO_EXPANDED_TOOL_COMMIT_EVENT,
  commitExpandedLiveWorkspace,
  readExpandedLiveWorkspace,
  studioExpandedWorkspaceStorageKey,
  type ExpandedEngineLiveCommitRecord,
} from "./studio-expanded-tool-live-adapters";
import { filterExpandedTools } from "./studio-expanded-tools-catalog";

afterEach(() => {
  cleanup();
  localStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

/** 문서에 반영했다고 알리던 예전 문구. 예시 실행 화면에는 나오면 안 된다. */
const CLAIMS_APPLIED = /반영했어요|적용했어요|복원했어요|커밋했어요|바인딩했어요|실스토어/u;

function getCardForLoader(loaderId: StudioEcosystemLoaderId) {
  const card = filterExpandedTools({ categoryId: "all", query: "" }).find(
    (item) => item.command.panelLoaderId === loaderId,
  );
  if (card) return card;
  if (loaderId === "fresh-ideas-workbench") {
    return {
      command: {
        id: "eco.story.fresh-ideas-workbench",
        group: "collab-ai" as const,
        koreanLabel: "아이디어 리믹스 · 5-Lens 콘티 작업대",
        panelLoaderId: "fresh-ideas-workbench" as const,
        competitorAliases: [{ product: "Plotr" as const, terms: ["fresh ideas"], conceptNote: "5-Lens 콘티 작업대" }],
      },
      categoryId: "story-planning" as const,
      status: "ui-ready" as const,
      statusBadgeKo: "패널 준비됨",
      surfaceKind: "panel" as const,
      primaryProduct: "Plotr" as const,
      aliasPreviewTerms: ["Plotr"],
      matchedField: null,
    };
  }
  throw new Error(`카드를 찾을 수 없습니다: ${loaderId}`);
}

describe("StudioExpandedToolRunnerHost", () => {
  it("현재 원고 타임라인을 열기와 예시 연습을 분리하고 문서를 바꾸지 않는다", async () => {
    const card = getCardForLoader("anim-canvas-overlay");
    const loadedModule = await loadEcosystemModule("anim-canvas-overlay");
    const openAnimationTimeline = vi.fn(), commitPages = vi.fn(() => true), close = vi.fn();
    const view = render(
      <StudioLiveCanvasBridgeContext.Provider value={{ projectId: "motion", documentTitleKo: "원고", pages: [],
        currentPageId: "page", commitPages, openAnimationTimeline }}>
        <StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loadedModule} onBack={vi.fn()} onCloseDrawer={close} />
      </StudioLiveCanvasBridgeContext.Provider>,
    );
    const practice = screen.getByText("예시 애니메이션으로 연습하기");
    expect(practice.closest("details")?.open).toBe(false);
    expect(openAnimationTimeline).not.toHaveBeenCalled();
    fireEvent.click(practice);
    fireEvent.change(screen.getByRole("slider", { name: "예시 프레임 선택" }), { target: { value: "6" } });
    expect(screen.getByText("예시 프레임 6 / 12")).toBeTruthy();
    expect(openAnimationTimeline).not.toHaveBeenCalled();
    expect(commitPages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "현재 원고 타임라인 열기" }));
    expect(openAnimationTimeline).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(commitPages).not.toHaveBeenCalled();
    view.unmount();
    useI18n.setState({ lang: "en" });
    render(<StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loadedModule} onBack={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Open this page’s timeline" })).toBeNull();
    expect(screen.getByText("Practice with a sample animation").closest("details")?.open).toBe(true);
    expect(screen.getByText("This example does not change your page.")).toBeTruthy();
    const source = readFileSync(resolve(__dirname, "./StudioCuttoonEditorView.tsx"), "utf8");
    expect(source).toContain("openAnimationTimeline: () => { setTimelinePlaying(false); setTimelineOpen(true); }");
  });

  it("가져오기는 작업 패널로 안내하고 예시를 보려면 따로 펼친다", async () => {
    const card = getCardForLoader("clip-vector-sut-package");
    render(<StudioExpandedToolRunnerHost command={card.command} card={card} onBack={vi.fn()}
      loadedModule={await loadEcosystemModule("clip-vector-sut-package")} />);
    expect(screen.queryByText("예시 전용")).toBeNull();
    expect(screen.getByText("작업 패널")).toBeTruthy();
    const button = screen.getByTestId("expanded-tool-engine-run-sample");
    const sample = button.closest("details");
    expect(sample?.open).toBe(false);
    expect(screen.getByRole("region", { name: "원고와 브러시 가져오기" }).closest("details")).toBeNull();
    fireEvent.click(screen.getByText("글꼴 예시 보기"));
    expect(sample?.open).toBe(true);
  });

  it("실제 ui-ready 모듈(3D 두상 믹서·벽 숨김·AI 제안 게이트)을 인터랙티브 상태로 마운트한다", async () => {
    const onBack = vi.fn();

    // 1) 3D 두상 믹서 패널
    const headCard = getCardForLoader("head-mixer-3d-panel");
    const headMod = await loadEcosystemModule("head-mixer-3d-panel");
    const { unmount } = render(
      <StudioExpandedToolRunnerHost
        command={headCard.command}
        card={headCard}
        loadedModule={headMod}
        onBack={onBack}
      />,
    );
    expect(screen.getByTestId("studio-expanded-tool-runner").getAttribute("data-runner-mode")).toBe("ui-ready");
    expect(screen.getByTestId("studio-3d-head-mixer-panel")).toBeTruthy();
    expect(screen.getByTestId("expanded-tool-runner-body").className).toContain("overscroll-contain");

    // 스타일 버튼 클릭 시 실제 상태가 반응해야 한다
    fireEvent.click(screen.getByRole("button", { name: /로판 귀족/u }));
    expect(screen.getByTestId("expanded-tool-workbench-activity").textContent).toContain("3D 두상");

    // 돌아가기 버튼 검증
    fireEvent.click(screen.getByTestId("expanded-tool-runner-back"));
    expect(onBack).toHaveBeenCalledOnce();
    unmount();

    // 2) 그림자 보존 벽 숨김 토글
    const cutawayCard = getCardForLoader("bg3d-wall-cutaway-toggle");
    const cutawayMod = await loadEcosystemModule("bg3d-wall-cutaway-toggle");
    const renderedCutaway = render(
      <StudioExpandedToolRunnerHost
        command={cutawayCard.command}
        card={cutawayCard}
        loadedModule={cutawayMod}
        onBack={onBack}
      />,
    );
    expect(screen.getByTestId("studio-bg3d-wall-cutaway-toggle")).toBeTruthy();
    renderedCutaway.unmount();

    // 3) AI 제안 Diff 게이트 (승인 동작 확인)
    const diffCard = getCardForLoader("ai-proposal-diff-gate");
    const diffMod = await loadEcosystemModule("ai-proposal-diff-gate");
    render(
      <StudioExpandedToolRunnerHost
        command={diffCard.command}
        card={diffCard}
        loadedModule={diffMod}
        onBack={onBack}
      />,
    );
    expect(screen.getByTestId("expanded-tool-ui-stage").textContent).toContain("옥상 컷 카메라 앵글 강조");
  });

  it("전체 25종 ui-ready 모듈이 ErrorBoundary 폴백 없이 정상 마운트된다", async () => {
    const uiEntries = STUDIO_ECOSYSTEM_LAZY_ENTRIES.filter((entry) => entry.status === "ui-ready");
    expect(uiEntries).toHaveLength(25);

    for (const entry of uiEntries) {
      const card = getCardForLoader(entry.id);
      const loaded = await loadEcosystemModule(entry.id);
      const { unmount } = render(
        <StudioExpandedToolRunnerHost
          command={card.command}
          card={card}
          loadedModule={loaded}
          onBack={vi.fn()}
        />,
      );
      expect(screen.queryByTestId("expanded-tool-runner-error"), entry.id).toBeNull();
      expect(screen.getByTestId("expanded-tool-ui-stage"), entry.id).toBeTruthy();
      unmount();
    }
  }, 20_000);

  it.each([
    ["colorize-mask-engine", "채색 힌트 예시", "createColorizeHintStrokeFromPoints"],
    ["auto-layout-grid-engine", "배치 예시", "solveAutoLayoutContainer"],
  ] as const)("%s의 실제 도형을 먼저 보여 주고 함수명과 실행 시간은 접어 둔다", async (id, label, method) => {
    const card = getCardForLoader(id);
    const loadedModule = await loadEcosystemModule(id);
    render(<StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loadedModule} onBack={vi.fn()} />);
    fireEvent.click(screen.getByTestId("expanded-tool-engine-run-sample"));
    const result = screen.getByTestId("expanded-tool-engine-result");
    expect(result.querySelector("figure")?.textContent).toContain(label);
    const details = result.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain(method);
    expect(details?.textContent).toContain(" ms");
    expect(details?.contains(result.querySelector("figure"))).toBe(false);
    expect(result.querySelector("summary")?.textContent).not.toContain("Object");
  });

  it("실제 engine-ready 모듈의 export를 검사하고 1클릭 샘플 실행 결과를 표시한다", async () => {
    const card = getCardForLoader("planned-live2d-artmesh-rig");
    const loaded = await loadEcosystemModule("planned-live2d-artmesh-rig");
    render(
      <StudioExpandedToolRunnerHost
        command={card.command}
        card={card}
        loadedModule={loaded}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByTestId("expanded-tool-engine-stage")).toBeTruthy();
    const details = screen.getByTestId<HTMLDetailsElement>("expanded-tool-technical-details");
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("createGridArtMesh");
    expect(screen.getByTestId("expanded-tool-engine-stage").textContent).not.toMatch(/내보내기 [0-9]+건/u);
    expect(details.contains(screen.getByTestId("expanded-tool-engine-run-sample"))).toBe(false);

    fireEvent.click(screen.getByTestId("expanded-tool-engine-run-sample"));
    const result = screen.getByTestId("expanded-tool-engine-result");
    expect(result.getAttribute("data-execution-status")).toBe("ok");
    expect(result.textContent).toContain("createGridArtMesh");
    expect(result.textContent).toContain("예시를 실행했어요. 원고는 그대로예요.");
    expect(result.textContent).not.toMatch(CLAIMS_APPLIED);
  });

  it("전체 56종 engine-ready 모듈에 대해 실제 라이브 샘플 실행이 56/56 성공한다", async () => {
    const engineEntries = STUDIO_ECOSYSTEM_LAZY_ENTRIES.filter(
      (entry) => entry.status === "engine-ready",
    );
    expect(engineEntries).toHaveLength(56);

    const failures: string[] = [];
    for (const entry of engineEntries) {
      const loaded = await loadEcosystemModule(entry.id);
      if (isDeferredEcosystemModule(loaded)) {
        failures.push(`${entry.id}: deferred`);
        continue;
      }
      const report = executeLiveEngineSample(entry.id, loaded, entry.primaryExportName);
      if (report.status !== "ok") {
        failures.push(`${entry.id}: ${report.status} (${report.errorMessage ?? report.resultType})`);
      }
    }
    expect(failures).toEqual([]);
  }, 20_000);

  it("UI 컴포넌트 렌더링 중 오류가 발생하면 ErrorBoundary 복구 화면과 돌아가기 버튼을 표시한다", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const card = getCardForLoader("head-mixer-3d-panel");
      const onBack = vi.fn();
      const ThrowingPanel = () => {
        throw new Error("샘플 패널 강제 오류");
      };

      render(
        <StudioExpandedToolRunnerHost
          command={card.command}
          card={card}
          loadedModule={{ Studio3dHeadMixerPanel: ThrowingPanel }}
          onBack={onBack}
        />,
      );

      const alert = screen.getByTestId("expanded-tool-runner-error");
      expect(alert.textContent).toContain("샘플 패널 강제 오류");
      fireEvent.click(screen.getByRole("button", { name: "도구 목록으로 돌아가기" }));
      expect(onBack).toHaveBeenCalledOnce();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("신규 실행 호스트 소스에서 원시 색상·transition-all·any·@ts-ignore가 0건이다", () => {
    const files = [
      resolve(__dirname, "./StudioExpandedToolRunnerHost.tsx"),
      resolve(__dirname, "./StudioExpandedToolUiStage.tsx"),
      resolve(__dirname, "./studio-expanded-tool-ui-samples.ts"),
      resolve(__dirname, "./studio-expanded-tool-engine-runner.ts"),
      resolve(__dirname, "./studio-expanded-tool-live-adapters.ts"),
      resolve(__dirname, "./studio-expanded-tool-sample-adapters.ts"),
      resolve(__dirname, "./studio-expanded-tool-sample-i18n.ts"),
      resolve(__dirname, "./StudioExpandedEngineRealToolCard.tsx"),
      resolve(__dirname, "./use-studio-expanded-tool-live-notice.ts"),
      resolve(__dirname, "./StudioExpandedToolsDrawer.tsx"),
      resolve(__dirname, "./StudioStoryRemixToolHost.tsx"),
    ];
    const rawColorRe =
      /\b(?:bg|text|border|ring|from|to|via|shadow|accent)-(?:white|black|slate|amber|rose|sky|emerald|violet|fuchsia|red|green|blue|yellow|orange|indigo|purple|pink|cyan|teal|zinc|gray|neutral)(?:-[0-9]{2,3})?(?:\/[0-9]+)?|#[0-9a-fA-F]{3,8}\b|rgba?\(/gu;

    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src.match(rawColorRe), file).toBeNull();
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("@ts-nocheck");
    }
  });

  it("도구 머리말에는 실제로 듣는 Esc만 보이고 받아 주는 곳이 없는 단축키는 없다", async () => {
    const card = getCardForLoader("mesh-warp-overlay");
    const loadedModule = await loadEcosystemModule("mesh-warp-overlay");
    render(
      <StudioExpandedToolRunnerHost
        command={card.command}
        card={card}
        loadedModule={loadedModule}
        projectId="proj-runner-keys"
        onBack={vi.fn()}
      />,
    );
    const runner = screen.getByTestId("studio-expanded-tool-runner");
    expect([...runner.querySelectorAll("kbd")].map((key) => key.textContent)).toEqual(["Esc"]);
  });

  it("언더페인팅 카드는 문서에 그리지 않는다고 밝히고 자동 명암을 열며, Rive 예시 실행은 문서·작업 사본에 아무것도 쓰지 않는다", async () => {
    const projectId = "proj-runner-live";

    // 1) 3층 분리 A~F 언더페인팅 패널 + PSD 브리지
    const upCard = getCardForLoader("underpainting-panel");
    const upMod = await loadEcosystemModule("underpainting-panel");
    const upRender = render(
      <StudioExpandedToolRunnerHost
        command={upCard.command}
        card={upCard}
        loadedModule={upMod}
        projectId={projectId}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByTestId("studio-underpainting-colorize-panel")).toBeTruthy();
    expect(screen.getByTestId("underpainting-commit-canvas-btn")).toBeTruthy();
    expect(screen.getByTestId("underpainting-export-psd-btn")).toBeTruthy();
    expect(screen.queryByText(/영속 반영했어요/u)).toBeNull();
    upRender.unmount();

    // 2) Rive 엔진 스테이지(REA 14회차): 값을 바꿔 [예시로 실행해 보기]만 할 수 있고, 작업공간 적용 단추·초록 배지는 없다.
    const riveCard = getCardForLoader("planned-rive-state-machine");
    const riveMod = await loadEcosystemModule("planned-rive-state-machine");
    render(
      <StudioExpandedToolRunnerHost
        command={riveCard.command}
        card={riveCard}
        loadedModule={riveMod}
        projectId={projectId}
        onBack={vi.fn()}
      />,
    );
    const panel = screen.getByTestId("expanded-tool-live-adapter-panel");
    expect(screen.getByTestId("expanded-tool-document-apply-status").textContent).toBe("이 예시는 원고를 바꾸지 않아요.");
    expect(panel.textContent).not.toContain("대상:");
    expect(screen.queryByRole("button", { name: /작업공간에 적용/u })).toBeNull();
    expect(screen.queryByTestId("expanded-tool-engine-apply-live")).toBeNull();
    expect(screen.queryByTestId("expanded-tool-legacy-record")).toBeNull();

    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const commitEvents: Event[] = [];
    const onCommit = (event: Event) => commitEvents.push(event);
    window.addEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onCommit);
    try {
      fireEvent.change(screen.getByTestId("live-param-sfxTrigger"), { target: { value: "sparkle_sfx" } });
      fireEvent.click(screen.getByRole("button", { name: "예시로 실행해 보기" }));
    } finally {
      window.removeEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onCommit);
    }

    const result = screen.getByTestId("expanded-tool-engine-result");
    expect(result.getAttribute("data-execution-status")).toBe("ok");
    expect(result.textContent).toContain("예시를 실행했어요. 원고는 그대로예요.");
    expect(result.textContent).toContain("SFX sparkle_sfx");
    fireEvent.change(screen.getByTestId("live-param-sfxTrigger"), { target: { value: "changed" } });
    expect(screen.queryByTestId("expanded-tool-engine-result")).toBeNull();
    expect(screen.getByTestId("studio-expanded-tool-runner").textContent).not.toMatch(CLAIMS_APPLIED);
    expect(screen.queryByTestId("expanded-tool-live-commit-badge")).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    expect(commitEvents).toEqual([]);
    expect(localStorage.getItem(studioExpandedWorkspaceStorageKey(projectId))).toBeNull();
  });

  it("예전 '작업공간에 적용' 기록은 문서에 반영되지 않았다고 보여 주고, 지우면 원고 시야 가이드는 그대로 남는다", async () => {
    const projectId = "proj-runner-legacy";
    commitExpandedLiveWorkspace(projectId, "webtoon-view-area-overlay", "원고 시야 가이드를 바꿨어요.",
      (prev) => ({ ...prev, webtoonViewArea: { ...prev.webtoonViewArea, visible: false, maskOpacity: 0.7 } }), { target: null });
    const oldSummary = "Rive 상태머신을 활성 컷에 바인딩했어요.";
    const record: ExpandedEngineLiveCommitRecord = {
      loaderId: "planned-rive-state-machine", targetSurfaceKo: "활성 컷 리깅", badgeTextKo: `${oldSummary} · 실스토어 반영`, summaryKo: oldSummary,
      params: { sfxTrigger: "impact_sfx" }, payload: {}, committedAt: "2026-11-20T00:00:00.000Z",
    };
    commitExpandedLiveWorkspace(projectId, "planned-rive-state-machine", oldSummary,
      (prev) => ({ ...prev, engineCommits: { ...prev.engineCommits, "planned-rive-state-machine": record } }), { target: null });

    const card = getCardForLoader("planned-rive-state-machine");
    const loaded = await loadEcosystemModule("planned-rive-state-machine");
    render(
      <StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loaded} projectId={projectId} onBack={vi.fn()} />,
    );

    const legacy = screen.getByTestId("expanded-tool-legacy-record");
    expect(legacy.textContent).toContain("이전 기록(문서에는 반영되지 않았어요)");
    expect(legacy.textContent).toContain("원고는 바뀌지 않았어요.");
    expect(screen.queryByText(oldSummary)).toBeNull();
    expect(screen.queryByTestId("expanded-tool-live-commit-badge")).toBeNull();

    // 알림 영역은 처음부터 빈칸으로 그려져 있고, 지우면 같은 영역의 글자만 바뀐다.
    const activity = screen.getByTestId("expanded-tool-workbench-activity");
    expect(activity.getAttribute("role")).toBe("status");
    expect(activity.textContent).toBe("");
    const clear = screen.getByRole("button", { name: "이전 기록 지우기" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByTestId("expanded-tool-legacy-record")).toBeNull();
    expect(screen.getByTestId("expanded-tool-workbench-activity")).toBe(activity);
    expect(activity.textContent).toBe("이전 기록을 지웠어요. 원고는 그대로예요.");
    // 누른 단추가 상자째 사라져도 초점은 같은 패널의 [예시로 실행해 보기]에 남는다(문서 끝으로 빠지지 않는다).
    expect(document.activeElement).toBe(screen.getByTestId("expanded-tool-engine-run-sample"));
    const after = readExpandedLiveWorkspace(projectId);
    expect(after.engineCommits).toEqual({});
    expect(after.commitHistory.map((envelope) => envelope.loaderId)).toEqual(["webtoon-view-area-overlay"]);
    expect(after.webtoonViewArea).toMatchObject({ visible: false, maskOpacity: 0.7 });
  });

  it("예전 기록을 지우지 못하면 그 사실과 다음 행동을 알리고 기록을 그대로 보여 준다", async () => {
    const projectId = "proj-runner-legacy-blocked";
    const record: ExpandedEngineLiveCommitRecord = {
      loaderId: "patchmatch-inpaint-engine", targetSurfaceKo: "활성 레이어", badgeTextKo: "실스토어 반영", summaryKo: "채우기를 반영했어요.",
      params: {}, payload: {}, committedAt: "2026-11-20T00:00:00.000Z",
    };
    commitExpandedLiveWorkspace(projectId, "patchmatch-inpaint-engine", record.summaryKo,
      (prev) => ({ ...prev, engineCommits: { ...prev.engineCommits, "patchmatch-inpaint-engine": record } }), { target: null });
    const card = getCardForLoader("patchmatch-inpaint-engine");
    const loaded = await loadEcosystemModule("patchmatch-inpaint-engine");
    render(<StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loaded} projectId={projectId} onBack={vi.fn()} />);

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("저장 한도 초과"); });
    const failed = "이전 기록을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.";
    const activity = screen.getByTestId("expanded-tool-workbench-activity");
    const clear = screen.getByRole("button", { name: "이전 기록 지우기" });
    clear.focus();
    fireEvent.click(clear);
    expect(activity.textContent).toBe(failed);
    expect(screen.getByTestId("expanded-tool-legacy-record")).toBeTruthy();
    // 지우지 못하면 상자와 단추가 남으므로 초점도 그 단추에 그대로 둔다.
    expect(document.activeElement).toBe(clear);

    // 다시 눌러 또 실패하면 같은 알림을 비웠다가 다시 넣어 화면 읽기 프로그램이 다시 읽게 한다.
    fireEvent.click(clear);
    expect(activity.textContent).toBe("");
    await waitFor(() => expect(activity.textContent).toBe(failed));
    expect(screen.getByTestId("expanded-tool-workbench-activity")).toBe(activity);
  });

  it("PatchMatch·음성 엔진은 맨 위 카드로 실제 도구를 잇고, 그림 레이어 대화 상자가 열리면 서랍을 닫는다", async () => {
    const requested: string[] = [];
    const answerOpened = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (!isStudioFreeLayerEditOpenDetail(detail)) return;
      requested.push(detail.mode);
      detail.outcome = "opened";
    };
    window.addEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, answerOpened);
    try {
      const onCloseDrawer = vi.fn();
      const pmCard = getCardForLoader("patchmatch-inpaint-engine");
      const pmRender = render(
        <StudioExpandedToolRunnerHost
          command={pmCard.command}
          card={pmCard}
          loadedModule={await loadEcosystemModule("patchmatch-inpaint-engine")}
          projectId="proj-runner-real-tool"
          onBack={vi.fn()}
          onCloseDrawer={onCloseDrawer}
        />,
      );
      const stage = screen.getByTestId("expanded-tool-engine-stage");
      expect(stage.firstElementChild?.getAttribute("data-real-tool")).toBe("free-layer-erase");
      fireEvent.click(screen.getByRole("button", { name: "선택한 그림 레이어에서 AI 지우기·채우기 열기" }));
      expect(requested).toEqual(["remove"]);
      expect(onCloseDrawer).toHaveBeenCalledOnce();
      pmRender.unmount();

      const voiceCard = getCardForLoader("neural-voice-lipsync-engine");
      const voiceRender = render(
        <StudioExpandedToolRunnerHost
          command={voiceCard.command}
          card={voiceCard}
          loadedModule={await loadEcosystemModule("neural-voice-lipsync-engine")}
          onBack={vi.fn()}
        />,
      );
      expect(screen.getByTestId("expanded-tool-engine-stage").textContent).toContain("이 예시 시간표는 소리를 내지 않아요.");
      expect(screen.getByRole("link", { name: "모션 웹툰 열기(새 탭)" }).getAttribute("href")).toBe("/studio/motion-webtoon");
      voiceRender.unmount();

      const riveCard = getCardForLoader("planned-rive-state-machine");
      render(
        <StudioExpandedToolRunnerHost
          command={riveCard.command}
          card={riveCard}
          loadedModule={await loadEcosystemModule("planned-rive-state-machine")}
          onBack={vi.fn()}
        />,
      );
      expect(screen.queryByTestId("expanded-tool-real-tool-card")).toBeNull();
    } finally {
      window.removeEventListener(STUDIO_FREE_LAYER_EDIT_OPEN_EVENT, answerOpened);
      takeStudioFreeLayerEditRequest();
    }
  });

  it("화면 언어가 영어면 예시 실행 안내·결과 머리말도 영어로 보인다", async () => {
    useI18n.setState({ lang: "en" });
    const card = getCardForLoader("planned-rive-state-machine");
    const loaded = await loadEcosystemModule("planned-rive-state-machine");
    render(<StudioExpandedToolRunnerHost command={card.command} card={card} loadedModule={loaded} projectId="proj-runner-en" onBack={vi.fn()} />);
    expect(screen.getByTestId("expanded-tool-document-apply-status").textContent).toBe("This sample leaves your work unchanged.");
    fireEvent.click(screen.getByRole("button", { name: "Try it with sample data" }));
    const result = screen.getByTestId("expanded-tool-engine-result");
    expect(result.textContent).toContain("Sample complete. Your work is unchanged.");
    expect(result.textContent).toContain("Computed one frame of the sample state machine");
  });
});
