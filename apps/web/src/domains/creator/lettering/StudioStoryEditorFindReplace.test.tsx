// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

import type { PageState } from "../project/page-state";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import type { SeededScriptCanvasResult } from "./studio-script-to-panels-seed";
import { StudioStoryEditorFindReplace } from "./StudioStoryEditorFindReplace";

afterEach(() => cleanup());

const INITIAL_PAGES: readonly DialoguePageLike[] = [
  {
    id: "p1",
    elements: [
      { id: "b1", type: "bubble", text: "서연아, 오늘 학교 가?", x: 40, y: 40 },
      { id: "b2", type: "bubble", text: "서연 잠긴 대사", x: 40, y: 200, locked: true },
    ],
  },
  {
    id: "p2",
    elements: [{ id: "b3", type: "text", text: "서연이 웃으며 대답했다.", x: 40, y: 60 }],
  },
];

function StatefulFindReplace({
  onNavigateMatch,
  onSeedFromScript,
}: {
  readonly onNavigateMatch?: (pageId: string, elementId: string) => void;
  readonly onSeedFromScript?: (result: SeededScriptCanvasResult) => void;
}): ReactElement {
  const [pages, setPages] = useState<readonly DialoguePageLike[]>(INITIAL_PAGES);
  return (
    <div>
      <StudioStoryEditorFindReplace
        pages={pages}
        currentPageId="p1"
        onApplyPages={(next) => setPages(next)}
        onNavigateMatch={onNavigateMatch}
        onSeedFromScript={onSeedFromScript}
      />
      <output data-testid="snapshot">
        {pages.map((p) => p.elements.map((e) => e.text).join("|")).join(" // ")}
      </output>
    </div>
  );
}

describe("컷 사이 전환 단추", () => {
  const frame = (id: string, name: string, y: number) =>
    ({ id, type: "frame", name, x: 48, y, width: 624, height: 500, bgColor: "#ffffff", stroke: "#111111", strokeWidth: 4 }) as const;

  /** 이야기 편집기가 보낸 페이지를 열린 캔버스에 합쳐 다시 받는다. */
  function LiveCanvas() {
    const [pages, setPages] = useState<PageState[]>([
      { id: "p1", bg: "#ffffff", bgGrad: null, canvasH: 2_000, elements: [frame("c1", "컷 1 · 섬광 폭발", 120), frame("c2", "컷 2 · 암전", 840)] },
    ]);
    return <StudioStoryEditorFindReplace pages={pages} currentPageId="p1"
      onApplyPages={(next) => setPages((current) => mergeSeededDialoguePagesIntoLiveCanvasPages(current, "p1", next))} />;
  }

  it("넣은 뒤 다시 누르면 새로 넣었다고 하지 않고 이미 제자리에 있다고 알린다", () => {
    render(<LiveCanvas />);
    const press = () => fireEvent.click(screen.getByRole("button", { name: /전환/u }));
    press();
    expect(screen.getByText(/신규 2건/u)).toBeTruthy();
    press();
    expect(screen.queryByText(/신규 2건/u)).toBeNull();
    expect(screen.getByText("컷 사이 전환 2건이 이미 제자리에 있어요.")).toBeTruthy();
  });
});

describe("StudioStoryEditorFindReplace", () => {
  it("전 페이지 대사 검색·탐색·일괄 치환·잠김 보호·되돌리기를 수행한다", () => {
    const onNavigateMatch = vi.fn();
    render(<StatefulFindReplace onNavigateMatch={onNavigateMatch} />);

    fireEvent.change(screen.getByLabelText("찾을 대사"), { target: { value: "서연" } });
    expect(screen.getByText("1 / 3건")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 일치 항목" }));
    expect(onNavigateMatch).toHaveBeenCalledWith("p1", "b2");

    fireEvent.change(screen.getByLabelText("바꿀 대사"), { target: { value: "하윤" } });
    expect(screen.getByText(/잠긴 대사 1건은 보호되어/)).toBeTruthy();

    // 일괄 치환: 잠김 1건 제외, 2건 치환
    fireEvent.click(screen.getByRole("button", { name: "모두 바꾸기 (2건)" }));
    expect(screen.getByTestId("snapshot").textContent).toBe(
      "하윤아, 오늘 학교 가?|서연 잠긴 대사 // 하윤이 웃으며 대답했다.",
    );

    // 1클릭 되돌리기
    fireEvent.click(screen.getByRole("button", { name: "치환 되돌리기" }));
    expect(screen.getByTestId("snapshot").textContent).toBe(
      "서연아, 오늘 학교 가?|서연 잠긴 대사 // 서연이 웃으며 대답했다.",
    );
  });

  it("곡선 효과음 적용 전 원고 스냅샷을 잡고 정확히 복원한다", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p1",
        elements: [
          { id: "sfx", type: "text", text: "콰광!", sfxPresetId: "sfx-kwakwang" },
        ],
      },
    ];
    const onApplyPages = vi.fn();
    const restore = vi.fn(() => true);
    const captureExactUndo = vi.fn(() => restore);
    render(
      <StudioStoryEditorFindReplace
        pages={pages}
        projectId="test-work"
        currentPageId="p1"
        onApplyPages={onApplyPages}
        captureExactUndo={captureExactUndo}
      />,
    );

    fireEvent.click(screen.getByTestId("story-editor-autostyle-sfx-btn"));
    expect(captureExactUndo).toHaveBeenCalledTimes(1);
    expect(onApplyPages).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "치환 되돌리기" }));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(onApplyPages).toHaveBeenCalledTimes(1);
  });

  it("접이식 대본 입력에서 [컷 N] 마커를 파싱해 시드 콜백을 호출한다", () => {
    const onSeedFromScript = vi.fn();
    render(<StatefulFindReplace onSeedFromScript={onSeedFromScript} />);

    fireEvent.change(screen.getByLabelText("대본 입력"), {
      target: { value: "[컷 1]\n민수: 안녕!\n[컷 2]\n서연: 반가워!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "대본으로 컷·말풍선 시드" }));

    expect(onSeedFromScript).toHaveBeenCalledTimes(1);
    const seeded = onSeedFromScript.mock.calls[0]![0] as SeededScriptCanvasResult;
    expect(seeded.totalCutCount).toBe(2);
    expect(seeded.totalDialogueCount).toBe(2);
  });
});
