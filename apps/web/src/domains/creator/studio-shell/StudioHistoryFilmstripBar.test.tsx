// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioCheckpoint } from "../studio-checkpoints";
import { StudioHistoryFilmstripBar } from "./StudioHistoryFilmstripBar";
import type { StudioSessionResumeState } from "./studio-session-resume";

function makeCheckpoint(id: string, name: string, createdAt: string, elements: unknown[] = []): StudioCheckpoint {
  return {
    id,
    name,
    createdAt,
    payload: {
      version: 2,
      currentPageId: "page-1",
      pagesList: [{ id: "page-1", canvasW: 800, canvasH: 1200, bg: "#ffffff", elements }],
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioHistoryFilmstripBar", () => {
  it("실제 요소 기반 미니 썸네일 필름스트립 슬라이더와 키보드 좌우·Escape 이동, 복원 콜백을 연결한다", () => {
    const checkpoints = [
      makeCheckpoint("cp-3", "대사 수정", "2026-12-27T05:30:00.000Z", [
        { id: "e1", type: "frame", x: 40, y: 40, width: 700, height: 500 },
        { id: "e2", type: "bubble", x: 100, y: 80, width: 240, height: 120 },
        { id: "e3", type: "text", x: 120, y: 120, width: 180, height: 40 },
        { id: "e4", type: "draw", points: [60, 600, 180, 660, 320, 620] },
      ]),
      makeCheckpoint("cp-2", "선화 스케치", "2026-12-27T05:15:00.000Z", [
        { id: "e1", type: "draw", points: [20, 200, 240, 340] },
      ]),
      makeCheckpoint("cp-1", "빈 컷 시작", "2026-12-27T05:00:00.000Z", []),
    ];

    const onSelectCheckpointId = vi.fn();
    const onRestoreCheckpoint = vi.fn();
    const resumeState: StudioSessionResumeState = {
      workKey: "work-1",
      lastPageId: "page-2",
      zoom: 1.25,
      scrollLeft: 20,
      scrollTop: 440,
      activeTool: "draw",
      penSize: 6,
      penColor: "#223344",
      savedAt: "2026-12-27T05:25:00.000Z",
    };

    const { rerender } = render(
      <StudioHistoryFilmstripBar
        mode="local"
        interactionLocked={false}
        checkpoints={checkpoints}
        selectedCheckpointId={null}
        onSelectCheckpointId={onSelectCheckpointId}
        onRestoreCheckpoint={onRestoreCheckpoint}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={resumeState}
        resumePageLabel="2컷 전개"
        resumeNotice={null}
        canSaveResume
        canRestoreResume
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );

    const resumeBar = screen.getByTestId("studio-session-resume-bar");
    expect(resumeBar.textContent).toContain("2컷 전개");
    expect(resumeBar.textContent).toContain("125%");
    expect(resumeBar.textContent).toContain("20,440");
    expect(resumeBar.textContent).toContain("6px");

    const strip = screen.getByTestId("studio-history-filmstrip");
    expect(strip.querySelectorAll("polyline").length).toBe(2);
    expect(strip.textContent).toContain("3/3");

    const slider = within(strip).getByRole("slider", { name: "저장 시점 슬라이더" }) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "0" } });
    expect(onSelectCheckpointId).toHaveBeenCalledWith("cp-1");

    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(onSelectCheckpointId).toHaveBeenCalledWith("cp-2");

    rerender(
      <StudioHistoryFilmstripBar
        mode="local"
        interactionLocked={false}
        checkpoints={checkpoints}
        selectedCheckpointId="cp-2"
        onSelectCheckpointId={onSelectCheckpointId}
        onRestoreCheckpoint={onRestoreCheckpoint}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={resumeState}
        resumePageLabel="2컷 전개"
        resumeNotice="saved"
        canSaveResume
        canRestoreResume
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("현재 작업 위치를 기억했어요.");
    fireEvent.click(within(strip).getByRole("button", { name: "선택 시점 복원" }));
    expect(onRestoreCheckpoint).toHaveBeenCalledWith(checkpoints[1]);

    fireEvent.keyDown(within(strip).getByRole("slider", { name: "저장 시점 슬라이더" }), { key: "Escape" });
    expect(onSelectCheckpointId).toHaveBeenCalledWith(null);
  });

  it("줌·도구·펜 값이 없으면 기본값을 꾸며 표시하지 않고 실제 저장된 컷·스크롤만 보여 준다", () => {
    render(
      <StudioHistoryFilmstripBar
        mode="local"
        interactionLocked={false}
        checkpoints={[]}
        selectedCheckpointId={null}
        onSelectCheckpointId={vi.fn()}
        onRestoreCheckpoint={vi.fn()}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={{
          workKey: "work-2",
          lastPageId: "page-3",
          scrollLeft: 10,
          scrollTop: 240,
          savedAt: "2026-12-27T05:25:00.000Z",
        }}
        resumePageLabel="3컷 클라이맥스"
        resumeNotice={null}
        canSaveResume
        canRestoreResume
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );

    const resumeBar = screen.getByTestId("studio-session-resume-bar");
    expect(resumeBar.textContent).toContain("3컷 클라이맥스");
    expect(resumeBar.textContent).toContain("10,240");
    expect(resumeBar.textContent).not.toContain("100%");
    expect(resumeBar.textContent).not.toContain("펜");
    expect(resumeBar.textContent).not.toContain("px");
  });

  it("서버 기록이 비어 있으면 빈 래퍼를 렌더링하지 않는다", () => {
    const { container } = render(
      <StudioHistoryFilmstripBar
        mode="server"
        interactionLocked={false}
        checkpoints={[]}
        selectedCheckpointId={null}
        onSelectCheckpointId={vi.fn()}
        onRestoreCheckpoint={vi.fn()}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={null}
        resumePageLabel={null}
        resumeNotice={null}
        canSaveResume={false}
        canRestoreResume={false}
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("체크포인트가 2개 이상일 때 각 필름스트립 카드에 44px 비교 버튼을 표시하고 클릭 시 해당 스냅샷을 넘긴다", () => {
    const cpNew = makeCheckpoint("cp-2", "2차 선화", "2026-12-27T05:20:00.000Z", [
      { id: "e1", type: "draw", points: [10, 20, 120, 80] },
    ]);
    const cpOld = makeCheckpoint("cp-1", "1차 스케치", "2026-12-27T05:00:00.000Z", []);
    const onCompareCheckpoint = vi.fn();

    const { rerender } = render(
      <StudioHistoryFilmstripBar
        mode="local"
        interactionLocked={false}
        checkpoints={[cpNew, cpOld]}
        selectedCheckpointId={null}
        onSelectCheckpointId={vi.fn()}
        onRestoreCheckpoint={vi.fn()}
        onCompareCheckpoint={onCompareCheckpoint}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={null}
        resumePageLabel={null}
        resumeNotice={null}
        canSaveResume={false}
        canRestoreResume={false}
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );

    const compareOld = screen.getByTestId("filmstrip-compare-cp-1");
    expect(compareOld.className).toContain("min-h-11");
    fireEvent.click(compareOld);
    expect(onCompareCheckpoint).toHaveBeenCalledWith(cpOld);

    rerender(
      <StudioHistoryFilmstripBar
        mode="local"
        interactionLocked={false}
        checkpoints={[cpNew]}
        selectedCheckpointId={null}
        onSelectCheckpointId={vi.fn()}
        onRestoreCheckpoint={vi.fn()}
        onCompareCheckpoint={onCompareCheckpoint}
        serverRevisions={[]}
        selectedServerRevisionNumber={null}
        onSelectServerRevisionNumber={vi.fn()}
        onReviewServerRevision={vi.fn()}
        resumeState={null}
        resumePageLabel={null}
        resumeNotice={null}
        canSaveResume={false}
        canRestoreResume={false}
        restoreResumeUnavailableReason={null}
        onSaveResume={vi.fn()}
        onRestoreResume={vi.fn()}
        onClearResume={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("filmstrip-compare-cp-2")).toBeNull();
  });
});
