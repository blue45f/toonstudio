// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { DICT, getI18nRuntimeTranslationSourceKeys } from "@/shared/lib/i18n-dictionary";

import { STUDIO_CHECKPOINT_LIMIT, type StudioCheckpoint } from "../studio-checkpoints";
import { parseStudioProjectFile, type StudioProjectFile } from "../project/project-file";
import { diffStudioProjectRevisions } from "../workspace/revision-diff";
import type { StudioServerRevisionComparison } from "../workspace/server-revision-comparison";
import {
  StudioCheckpointPanel,
  type StudioCheckpointPanelProps,
  type StudioServerRevisionSummary,
} from "../StudioCheckpointPanel";

const getWorkRevisionComparisonMock = vi.fn();
const runStudioRevisionComparisonMock = vi.fn();

vi.mock("@/platform/creator-client", () => ({
  getWorkRevisionComparison: (...args: unknown[]) => getWorkRevisionComparisonMock(...args),
}));

vi.mock("../studio-revision-compare-worker-client", () => ({
  runStudioRevisionComparison: (...args: unknown[]) => runStudioRevisionComparisonMock(...args),
}));

function syntheticProject(title: string, dialogue = "합성 테스트 대사"): StudioProjectFile {
  return parseStudioProjectFile({
    version: 2,
    title,
    pagesList: [
      {
        id: "page-1",
        name: "1컷 오프닝",
        elements: [{ id: "el-1", type: "text", text: dialogue, x: 12 }],
        bg: "#ffffff",
        bgGrad: null,
        canvasH: 1800,
      },
      {
        id: "page-2",
        name: "2컷 전개",
        elements: [],
        bg: "#ffffff",
        bgGrad: null,
        canvasH: 1800,
      },
    ],
  });
}

function syntheticCheckpoint(
  id: string,
  name: string,
  createdAt: string,
  pageCount = 2,
): StudioCheckpoint {
  return {
    id,
    name,
    createdAt,
    payload: {
      version: 2,
      title: "합성 원고",
      pagesList: Array.from({ length: pageCount }, (_, index) => ({
        id: `page-${index + 1}`,
        elements: [],
      })),
    },
  };
}

function buildSyntheticComparison(
  baseRevision: number,
  targetRevision: number,
  localProject: StudioProjectFile,
  targetTitle = "이전 서버 원고",
): StudioServerRevisionComparison {
  const baseProject = syntheticProject("현재 서버 기준", "기준 대사");
  const targetProject = syntheticProject(targetTitle, "이전 대사");
  return {
    targetRevision,
    baseRevision,
    localToTarget: diffStudioProjectRevisions(localProject, targetProject),
    serverToLocal: diffStudioProjectRevisions(baseProject, localProject),
    publicationImpact: { statusChange: null, changedRelations: [] },
    pageLabels: { "page-1": "1컷 오프닝", "page-2": "2컷 전개" },
  };
}

function baseProps(overrides: Partial<StudioCheckpointPanelProps> = {}): StudioCheckpointPanelProps {
  return {
    open: true,
    onClose: vi.fn(),
    checkpoints: [
      syntheticCheckpoint("cp-2", "서버 r4 복원 전 (2026. 11. 11.)", "2026-11-11T05:00:00.000Z", 3),
      syntheticCheckpoint("cp-1", "1화 대사 초안", "2026-11-10T12:00:00.000Z", 2),
    ],
    error: null,
    onCreate: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
}

function serverEnabledProps(
  overrides: Partial<StudioCheckpointPanelProps> = {},
): StudioCheckpointPanelProps {
  const generation = 1;
  const currentProject = syntheticProject("편집 중 원고", "수정된 대사");
  const revisions: readonly StudioServerRevisionSummary[] = [
    { revision: 4, restoredFromRevision: null, createdAt: "2026-11-11T05:30:00.000Z" },
    { revision: 3, restoredFromRevision: 1, createdAt: "2026-11-11T04:00:00.000Z" },
    { revision: 2, restoredFromRevision: null, createdAt: "2026-11-10T22:00:00.000Z" },
  ];
  return baseProps({
    serverWorkId: "synthetic-work-1",
    serverCurrentRevision: 4,
    serverRevisions: revisions,
    serverLoading: false,
    serverError: null,
    onReloadServer: vi.fn(),
    getCurrentProject: () => currentProject,
    getCurrentProjectGeneration: () => generation,
    onRestoreServer: vi.fn(async () => true),
    onNavigateServerChange: vi.fn(),
    ...overrides,
  });
}

beforeEach(() => {
  getWorkRevisionComparisonMock.mockReset();
  runStudioRevisionComparisonMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioCheckpointPanel · 저장 기록 이해 및 안전한 복구 선택", () => {
  it("로컬 전용 상태에서 계정 버전 비활성 사유, 보관 한도, 최신·복원 전 자동 보관·페이지 수 배지와 복원 결과 안내를 표시한다", () => {
    const fullCheckpoints = Array.from({ length: STUDIO_CHECKPOINT_LIMIT }, (_, index) =>
      syntheticCheckpoint(
        `cp-${index}`,
        index === 0 ? "서버 r3 복원 전 (자동)" : `작업 지점 ${index}`,
        "2026-11-11T05:00:00.000Z",
        index === 0 ? 4 : 2,
      ),
    );
    const props = baseProps({ checkpoints: fullCheckpoints });
    render(<StudioCheckpointPanel {...props} />);

    const statusStrip = screen.getByTestId("checkpoint-status-strip");
    expect(statusStrip.textContent).toContain(`이 기기 보관 ${STUDIO_CHECKPOINT_LIMIT}/${STUDIO_CHECKPOINT_LIMIT}개`);
    expect(statusStrip.textContent).toContain("한도 도달 · 새 저장 시 가장 오래된 기록 자동 정리");
    expect(statusStrip.textContent).toContain("계정 버전 미연결 (로그인·서버 저장 후 사용)");

    const guide = screen.getByTestId("checkpoint-mode-guide");
    expect(guide.textContent).toContain("확인 창이 먼저 열려요");
    expect(guide.textContent).toContain("페이지는 ⌘Z로 되돌릴 수 있지만");

    const serverTab = screen.getByRole("tab", { name: /계정의 저장 기록/u });
    expect(serverTab.hasAttribute("disabled")).toBe(true);
    expect(serverTab.getAttribute("aria-disabled")).toBe("true");

    const list = screen.getByRole("list", { name: "저장된 그림 기록" });
    const firstRow = within(list).getAllByRole("listitem")[0];
    if (!firstRow) throw new Error("체크포인트 첫 항목 누락");
    expect(firstRow.textContent).toContain("최신 저장");
    expect(firstRow.textContent).toContain("복원 전 자동 보관");
    expect(firstRow.textContent).toContain("페이지 4개");
    expect(firstRow.textContent).toContain("복원 시 확인 창 열림 · 삭제는 영구 제거");

    // 복원/삭제 버튼은 상위 확인 경계 콜백으로 정확히 위임된다.
    fireEvent.click(within(firstRow).getByRole("button", { name: /이 시점 복원/u }));
    expect(props.onRestore).toHaveBeenCalledWith(fullCheckpoints[0]);

    const nameInput = screen.getByLabelText("기록 이름 (선택)") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: /지금 상태 저장/u }));
    expect(props.onCreate).not.toHaveBeenCalled();
    const warning = screen.getByRole("status");
    expect(warning.textContent).toContain(`가장 오래된 기록 ‘작업 지점 ${STUDIO_CHECKPOINT_LIMIT - 1}’`);
    expect(warning.textContent).toContain("영구 삭제돼요.");

    fireEvent.click(screen.getByRole("button", { name: "가장 오래된 기록 삭제하고 저장" }));
    expect(props.onCreate).toHaveBeenCalledOnce();
    expect(props.onCreate).toHaveBeenCalledWith("이름 없는 저장 기록");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "지금 상태 저장" })).toBeTruthy();
  });

  it("서버 연결 상태에서 기준 revision, 단계 차이, 읽기 전용 비교 안내를 보여 주고 탭 키보드 순환과 포커스 복귀를 유지한다", () => {
    const opener = document.createElement("button");
    opener.textContent = "저장 기록 열기";
    document.body.appendChild(opener);
    opener.focus();

    const props = serverEnabledProps();
    const { rerender } = render(<StudioCheckpointPanel {...props} />);

    expect(screen.getByTestId("checkpoint-status-strip").textContent).toContain("현재 서버 기준 #4");

    const localTab = screen.getByRole("tab", { name: /이 기기에 저장/u });
    const serverTab = screen.getByRole("tab", { name: /계정의 저장 기록/u });
    const collabTab = screen.getByRole("tab", { name: /협업 워크벤치/u });

    localTab.focus();
    fireEvent.keyDown(localTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(serverTab);
    expect(props.onReloadServer).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId("checkpoint-mode-guide").textContent).toContain(
      "‘변경 검토’는 현재 원고를 바꾸지 않고 비교만 해요",
    );
    expect(screen.getByTestId("checkpoint-mode-guide").textContent).toContain(
      "복원을 확정하면 지금 편집본을 이 기기에 자동으로 백업",
    );

    const serverList = screen.getByRole("list", { name: "계정의 저장 기록" });
    const items = within(serverList).getAllByRole("listitem");
    const currentItem = items[0];
    const prevItem = items[1];
    const olderItem = items[2];
    if (!currentItem || !prevItem || !olderItem) throw new Error("서버 버전 목록 누락");

    expect(currentItem.textContent).toContain("현재 열려 있는 서버 기준");
    expect(within(currentItem).getByRole("button", { name: "현재 버전" }).hasAttribute("disabled")).toBe(true);
    expect(prevItem.textContent).toContain("현재 기준 대비 1단계 이전");
    expect(prevItem.textContent).toContain("저장 #1에서 복원");
    expect(prevItem.textContent).toContain("읽기 전용 비교 후 복원 결정");
    expect(olderItem.textContent).toContain("현재 기준 대비 2단계 이전");

    fireEvent.keyDown(serverTab, { key: "End" });
    expect(document.activeElement).toBe(collabTab);
    expect(screen.getByTestId("checkpoint-mode-guide").textContent).toContain(
      "현재 원고를 바꾸지 않고 이 기기 보관본과 서버 버전을 나란히 비교해요",
    );

    rerender(<StudioCheckpointPanel {...props} open={false} />);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("변경 검토 중 취소·중복 요청 정리, stale 로컬 편집 차단, 복구 잠금(닫기·탭·Esc)을 그대로 지킨다", async () => {
    let generation = 10;
    const localProject = syntheticProject("편집 중 원고", "수정된 대사");
    const restoreResolveRef: { current: ((value: boolean) => void) | null } = { current: null };
    const onRestoreServer = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          restoreResolveRef.current = resolve;
        }),
    );

    let firstAttemptSignal: AbortSignal | undefined;
    getWorkRevisionComparisonMock.mockImplementationOnce(
      (_workId: string, _revision: number, signal?: AbortSignal) => {
        firstAttemptSignal = signal;
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            const abortError = new Error("Aborted");
            abortError.name = "AbortError";
            reject(abortError);
          });
        });
      },
    );
    getWorkRevisionComparisonMock.mockImplementationOnce(
      (_workId: string, _revision: number, signal?: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            const abortError = new Error("Aborted");
            abortError.name = "AbortError";
            reject(abortError);
          });
        }),
    );

    const props = serverEnabledProps({
      getCurrentProject: () => localProject,
      getCurrentProjectGeneration: () => generation,
      onRestoreServer,
    });
    const { rerender } = render(<StudioCheckpointPanel {...props} />);

    // 서버 탭 진입 후 r3 비교 시작 -> Esc로 비교를 취소하면 AbortSignal이 즉시 중단되고 패널은 닫히지 않는다.
    fireEvent.click(screen.getByRole("tab", { name: /계정의 저장 기록/u }));
    const firstReviewButton = screen.getAllByRole("button", { name: "변경 검토" })[0];
    if (!firstReviewButton) throw new Error("변경 검토 버튼 누락");
    fireEvent.click(firstReviewButton);

    await waitFor(() => {
      expect(screen.getByText(/두 버전을 안전하게 비교하는 중/u)).toBeTruthy();
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(firstAttemptSignal?.aborted).toBe(true);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("list", { name: "계정의 저장 기록" })).toBeTruthy();

    // 정상 비교 응답(합성 mock) 준비
    getWorkRevisionComparisonMock.mockImplementation(async (_workId: string, revision: number) => ({
      revision,
      snapshot: syntheticProject(revision === 4 ? "현재 서버 기준" : "과거 서버 r2"),
    }));
    runStudioRevisionComparisonMock.mockImplementation(async () =>
      buildSyntheticComparison(4, 2, localProject),
    );

    const secondReviewButton = screen.getAllByRole("button", { name: "변경 검토" })[1];
    if (!secondReviewButton) throw new Error("두 번째 변경 검토 버튼 누락");
    fireEvent.click(secondReviewButton);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /이 버전 복원/u })).toBeTruthy();
    });

    // 1) 비교 완료 후 로컬 세대(generation)가 바뀌면 복원을 차단하고 경고를 유지한다.
    fireEvent.click(screen.getByRole("button", { name: /이 버전 복원/u }));
    expect(screen.getByText(/정말 서버 버전 r2를 현재 버전으로 복원할까요/u)).toBeTruthy();
    generation = 11;
    fireEvent.click(screen.getByRole("button", { name: "r2 복원 확정" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("변경 검토 후 편집본이 달라졌어요");
    });
    expect(onRestoreServer).not.toHaveBeenCalled();

    // 2) 다시 비교한 뒤 실제 복원 중에는 복구 잠금 배지가 표시되고 닫기·탭 전환·Esc가 모두 잠긴다.
    fireEvent.click(screen.getByRole("button", { name: /다시 비교/u }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /이 버전 복원/u })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /이 버전 복원/u }));
    fireEvent.click(screen.getByRole("button", { name: "r2 복원 확정" }));

    await waitFor(() => {
      expect(screen.getByText(/복원 적용 중 · 안전을 위해 닫기·탭 이동 잠금/u)).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "저장 기록 닫기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("tab", { name: /이 기기에 저장/u }).hasAttribute("disabled")).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).not.toHaveBeenCalled();

    // 복원 도중 serverCurrentRevision이 갱신돼도 serverRestoreBusy 동안은 강제 리셋되지 않다가 완료 후 해제된다.
    rerender(<StudioCheckpointPanel {...props} serverCurrentRevision={5} />);
    restoreResolveRef.current?.(true);
    await waitFor(() => {
      expect(screen.queryByText(/복원 적용 중 · 안전을 위해 닫기·탭 이동 잠금/u)).toBeNull();
    });
  });

  it("서로 다른 로컬 문서의 resumeScopeKey는 독립 저장되어 덮어쓰지 않는다", () => {
    window.localStorage.clear();
    const docOneProject = parseStudioProjectFile({
      version: 2,
      title: "로컬 문서 1",
      currentPageId: "page-2",
      pagesList: [
        { id: "page-1", name: "1컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1800 },
        { id: "page-2", name: "2컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1800 },
      ],
    });
    const docTwoProject = parseStudioProjectFile({
      version: 2,
      title: "로컬 문서 2",
      currentPageId: "page-1",
      pagesList: [
        { id: "page-1", name: "다른 1컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1800 },
      ],
    });
    const scopeOne = JSON.stringify(["document", "user-1", { projectId: "proj-a", documentId: "doc-1" }]);
    const scopeTwo = JSON.stringify(["document", "user-1", { projectId: "proj-a", documentId: "doc-2" }]);

    const view = render(
      <StudioCheckpointPanel
        {...baseProps({
          serverWorkId: undefined,
          resumeScopeKey: scopeOne,
          getCurrentProject: () => docOneProject,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "위치 기억" }));
    expect(screen.getByTestId("studio-session-resume-bar").textContent).toContain("2컷");

    view.rerender(
      <StudioCheckpointPanel
        {...baseProps({
          serverWorkId: undefined,
          resumeScopeKey: scopeTwo,
          getCurrentProject: () => docTwoProject,
        })}
      />,
    );
    expect(screen.getByTestId("studio-session-resume-bar").textContent).toContain("기억된 위치 없음");
    fireEvent.click(screen.getByRole("button", { name: "위치 기억" }));
    expect(screen.getByTestId("studio-session-resume-bar").textContent).toContain("다른 1컷");

    view.rerender(
      <StudioCheckpointPanel
        {...baseProps({
          serverWorkId: undefined,
          resumeScopeKey: scopeOne,
          getCurrentProject: () => docOneProject,
        })}
      />,
    );
    expect(screen.getByTestId("studio-session-resume-bar").textContent).toContain("2컷");
    expect(window.localStorage.getItem("toonstudio-studio-session-resume:local-studio-work")).toBeNull();
  });

  it("필름스트립 스냅샷이 2개 이상이면 각 카드의 비교 버튼으로 나란히·슬라이더 구조 비교를 열고 원클릭 복원한다", () => {
    const cpOlder: StudioCheckpoint = {
      id: "cp-old",
      name: "1화 스케치",
      createdAt: "2026-11-10T10:00:00.000Z",
      payload: {
        version: 2,
        title: "1화 스케치",
        currentPageId: "page-1",
        pagesList: [
          {
            id: "page-1",
            name: "1컷 오프닝",
            bg: "#ffffff",
            bgGrad: null,
            canvasH: 1800,
            elements: [
              { id: "el-frame", type: "frame", x: 30, y: 30, width: 640, height: 480 },
              { id: "el-text", type: "text", text: "초안 대사", x: 60, y: 80, width: 240, height: 60 },
            ],
          },
        ],
      },
    };
    const cpLatest: StudioCheckpoint = {
      id: "cp-latest",
      name: "1화 선화 완료",
      createdAt: "2026-11-10T11:00:00.000Z",
      payload: {
        version: 2,
        title: "1화 선화 완료",
        currentPageId: "page-1",
        pagesList: [
          {
            id: "page-1",
            name: "1컷 오프닝",
            bg: "#ffffff",
            bgGrad: null,
            canvasH: 1800,
            elements: [
              { id: "el-frame", type: "frame", x: 30, y: 30, width: 640, height: 480 },
              { id: "el-text", type: "text", text: "수정된 대사", x: 120, y: 80, width: 240, height: 60 },
              { id: "el-stroke", type: "draw", points: [40, 200, 180, 260, 320, 220] },
            ],
          },
        ],
      },
    };

    const props = baseProps({ checkpoints: [cpLatest, cpOlder] });
    const { rerender } = render(<StudioCheckpointPanel {...props} />);

    const strip = screen.getByTestId("studio-history-filmstrip");
    const olderCompareBtn = within(strip).getByTestId("filmstrip-compare-cp-old");
    const latestCompareBtn = within(strip).getByTestId("filmstrip-compare-cp-latest");
    expect(olderCompareBtn.className).toContain("min-h-11");
    expect(latestCompareBtn.className).toContain("min-h-11");

    // 최신 카드의 비교 버튼을 누르면 직전 스냅샷(cp-old)과 선택 스냅샷(cp-latest)을 구조 비교한다.
    fireEvent.click(latestCompareBtn);
    const compareView = screen.getByTestId("studio-revision-compare");
    const visualSection = within(compareView).getByTestId("studio-revision-visual-compare");
    expect(visualSection.textContent).toContain("기준 · 1화 스케치");
    expect(visualSection.textContent).toContain("선택 · 1화 선화 완료");
    expect(visualSection.textContent).toContain("요소 2 → 3");
    expect(visualSection.textContent).toContain("각 저장 시점의 선택된 페이지(없으면 첫 페이지)에서 최대 18개 요소의 배치와 대표 획을 도식으로 표시해요. 실제 작화를 렌더링하거나 모든 페이지를 표시하지는 않아요.");
    expect(visualSection.getAttribute("aria-label")).toBe("스냅샷 구조 비교");
    expect(within(visualSection).getByRole("img", { name: "기준 1화 스케치 구조 도식" })).toBeTruthy();
    expect(within(compareView).getByTestId("studio-revision-visual-side-by-side")).toBeTruthy();

    // 슬라이더 모드로 전환하고 위치를 조정한다.
    fireEvent.click(within(visualSection).getByRole("radio", { name: "슬라이더" }));
    const slider = within(visualSection).getByRole("slider", { name: "전후 구조 비교 슬라이더" }) as HTMLInputElement;
    expect(slider.value).toBe("50");
    fireEvent.change(slider, { target: { value: "72" } });
    expect(slider.value).toBe("72");
    expect(within(visualSection).getByTestId("studio-revision-visual-slider-before").getAttribute("style")).toMatch(/inset\(0(?:px)? 28% 0(?:px)? 0(?:px)?\)/u);

    // 원클릭 복원을 누르면 선택한 체크포인트로 바로 onRestore를 호출한다.
    fireEvent.click(within(compareView).getByRole("button", { name: /이 시점 복원/u }));
    expect(props.onRestore).toHaveBeenCalledWith(cpLatest);

    // 로컬 복원이 실패하면 구조 비교 화면을 유지한 채 오류 알림을 표시한다.
    rerender(<StudioCheckpointPanel {...props} error="복원할 원본 데이터를 읽지 못했어요." />);
    expect(screen.getByTestId("studio-revision-compare")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("복원할 원본 데이터를 읽지 못했어요.");
    rerender(<StudioCheckpointPanel {...props} />);

    // Esc로 비교 화면만 닫히고 패널 전체는 유지된다.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.queryByTestId("studio-revision-compare")).toBeNull();
    expect(screen.getByTestId("studio-history-filmstrip")).toBeTruthy();

    // 스냅샷이 1개뿐이면 필름스트립에 비교 버튼이 표시되지 않는다.
    rerender(<StudioCheckpointPanel {...baseProps({ checkpoints: [cpLatest] })} />);
    expect(screen.queryByTestId("filmstrip-compare-cp-latest")).toBeNull();
  });

  it("영어 화면에서 로컬 구조 비교 영역과 호출부 문구를 모두 영어로 표시한다", () => {
    const cpOlder: StudioCheckpoint = {
      id: "cp-en-old",
      name: "Ep 1 Sketch",
      createdAt: "2026-11-10T10:00:00.000Z",
      payload: syntheticProject("Ep 1 Sketch", "Old line"),
    };
    const cpLatest: StudioCheckpoint = {
      id: "cp-en-new",
      name: "Ep 1 Ink",
      createdAt: "2026-11-10T11:00:00.000Z",
      payload: syntheticProject("Ep 1 Ink", "New line"),
    };
    useI18n.setState({ lang: "en" });
    try {
      render(<StudioCheckpointPanel {...baseProps({ checkpoints: [cpLatest, cpOlder] })} />);
      const strip = screen.getByTestId("studio-history-filmstrip");
      fireEvent.click(within(strip).getByTestId("filmstrip-compare-cp-en-new"));

      const compareView = screen.getByTestId("studio-revision-compare");
      const visualSection = within(compareView).getByTestId("studio-revision-visual-compare");
      expect(compareView.getAttribute("aria-label")).toBe("Checkpoint layout comparison and change review");
      expect(compareView.textContent).toContain("Review changes");
      expect(compareView.textContent).toContain("Base: Ep 1 Sketch ↔ Selected: Ep 1 Ink");
      expect(compareView.textContent).toContain("Restore checkpoint");
      expect(within(compareView).getByRole("button", { name: "Back to checkpoints" })).toBeTruthy();
      expect(visualSection.getAttribute("aria-label")).toBe("Snapshot layout comparison");
      expect(visualSection.textContent).toContain("Layout comparison");
      expect(visualSection.textContent).toContain("A schematic shows up to 18 elements and sampled strokes from each checkpoint's selected page (or its first page). It does not render the artwork or show every page.");
      expect(within(visualSection).getByRole("img", { name: "Base Ep 1 Sketch layout schematic" })).toBeTruthy();
      expect(visualSection.textContent).toContain("Base · Ep 1 Sketch");
      expect(visualSection.textContent).toContain("Selected · Ep 1 Ink");
      expect(visualSection.textContent).not.toMatch(/[가-힣]/u);

      fireEvent.click(within(visualSection).getByRole("radio", { name: "Slider" }));
      const slider = within(visualSection).getByRole("slider", { name: "Before and after layout comparison slider" });
      expect(slider.getAttribute("aria-valuetext")).toBe("Base 50% · Selected 50%");
      expect(visualSection.textContent).toContain("Split position");
      expect(visualSection.textContent).not.toMatch(/[가-힣]/u);
    } finally {
      useI18n.setState({ lang: "ko" });
    }
  });

  it("로컬 저장 기록 이름을 전역 번역 원문에 등록하지 않고 플레이스홀더 번역 뒤에만 삽입한다", () => {
    const privateBase = "PRIVATE_DRAFT_BASE_4257";
    const privateTarget = "PRIVATE_DRAFT_TARGET_4257";
    const cpOlder: StudioCheckpoint = {
      id: "cp-priv-old",
      name: privateBase,
      createdAt: "2026-11-10T10:00:00.000Z",
      payload: syntheticProject(privateBase, "Old line"),
    };
    const cpLatest: StudioCheckpoint = {
      id: "cp-priv-new",
      name: privateTarget,
      createdAt: "2026-11-10T11:00:00.000Z",
      payload: syntheticProject(privateTarget, "New line"),
    };
    useI18n.setState({ lang: "en" });
    try {
      render(<StudioCheckpointPanel {...baseProps({ checkpoints: [cpLatest, cpOlder] })} />);
      fireEvent.click(within(screen.getByTestId("studio-history-filmstrip")).getByTestId("filmstrip-compare-cp-priv-new"));

      const compareView = screen.getByTestId("studio-revision-compare");
      expect(compareView.textContent).toContain(`Base: ${privateBase} ↔ Selected: ${privateTarget}`);
      expect(screen.getByRole("tabpanel", { name: `${privateTarget} layout comparison` })).toBeTruthy();

      const registeredValues = getI18nRuntimeTranslationSourceKeys().flatMap((key) => [
        DICT.ko?.[key] ?? "",
        DICT.en?.[key] ?? "",
      ]);
      expect(registeredValues.some((value) => value.includes(privateBase) || value.includes(privateTarget))).toBe(false);
    } finally {
      useI18n.setState({ lang: "ko" });
    }
  });
});
