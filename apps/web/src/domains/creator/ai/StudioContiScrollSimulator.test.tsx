// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioPageDnd } from "../project/page-dnd";
import { StudioStoryboardGridPanel, type StoryboardGridPage } from "../planning/StudioStoryboardGridPanel";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";
import { StudioContiScrollSimulatorStrip } from "./StudioContiScrollSimulatorStrip";

const idleDnd: StudioPageDnd = {
  dragIndex: null,
  dropSlot: null,
  itemProps: () => ({
    draggable: true,
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDrop: () => undefined,
    onDragEnd: () => undefined,
  }),
  indicatorFor: () => null,
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("375px 모바일 세로 스크롤 콘티 시뮬레이터 & 리듬 코치", () => {
  it("StudioContiScrollSimulatorStrip이 화자 필터와 행동 연출 변환·절단신공 강화 및 되돌리기를 수행한다", () => {
    const director = new StudioAiStoryboardDirector();
    function SimulatorHarness() {
      const [script, setScript] = useState(
        '이안: "지금 당장 저 봉인된 유적 문을 열지 않으면 우리가 지금까지 지켜온 모든 단서가 사라지고 말 거야!"\n서윤: "알았어, 내가 뒤를 맡을게."',
      );
      const result = director.direct(script);
      return (
        <div>
          <output data-testid="current-script">{script}</output>
          <StudioContiScrollSimulatorStrip
            storyboardResult={result}
            scriptInput={script}
            onApplyRefinedScript={setScript}
          />
        </div>
      );
    }

    render(<SimulatorHarness />);
    expect(screen.getByTestId("studio-conti-scroll-simulator")).toBeTruthy();
    expect(screen.getByTestId("conti-mobile-scroll-viewport").textContent).toContain("MOBILE 375px VIEW");

    const beforeScript = screen.getByTestId("current-script").textContent;
    fireEvent.click(screen.getByTestId("conti-show-dont-tell-btn"));
    expect(screen.getByTestId("current-script").textContent).toContain("시선과 손끝 멈칫 클로즈업");

    fireEvent.click(screen.getByTestId("conti-polish-undo-btn"));
    expect(screen.getByTestId("current-script").textContent).toBe(beforeScript);

    fireEvent.click(screen.getByTestId("conti-boost-cliffhanger-btn"));
    expect(screen.getByTestId("current-script").textContent).toContain("세로 여백 클리프행어");
  });

  it("한 컷에서 대답한 인물도 등장 인물에 넣고, 두 대사를 각각의 말풍선으로 보여 준다", () => {
    const script = '민지: "어디 가?" 준호: "집에 가."\n민지: "같이 가."\n나레이션: 비가 그쳤다.';
    render(
      <StudioContiScrollSimulatorStrip
        storyboardResult={new StudioAiStoryboardDirector().direct(script)}
        scriptInput={script}
        onApplyRefinedScript={vi.fn()}
      />,
    );
    const people = within(screen.getByRole("group", { name: "등장 화자 연속성 필터" }));
    expect(people.getAllByRole("button").map((button) => button.textContent)).toEqual(["민지(2컷)", "준호(1컷)"]);
    expect(screen.getByText("“어디 가?”")).toBeTruthy();
    expect(screen.getByText("“집에 가.”")).toBeTruthy();

    fireEvent.click(people.getByRole("button", { name: /준호/u }));
    const dimmed = [...screen.getByTestId("conti-mobile-scroll-viewport").querySelectorAll(".opacity-40")];
    expect(dimmed.map((cut) => /#\d/u.exec(cut.textContent ?? "")?.[0])).toEqual(["#2", "#3"]);
  });

  it("StudioStoryboardGridPanel의 세로 연출 리듬 코치가 미지정 페이지에 표준 샷 리듬을 배정하고 되돌린다", () => {
    function GridHarness() {
      const [pages, setPages] = useState<StoryboardGridPage[]>([
        { id: "p1", name: "1컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 },
        { id: "p2", name: "2컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 },
        { id: "p3", name: "3컷", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 },
      ]);
      return (
        <StudioStoryboardGridPanel
          open
          onClose={vi.fn()}
          pages={pages}
          currentPageId="p1"
          dnd={idleDnd}
          onSelectPage={vi.fn()}
          onAddPage={vi.fn()}
          onDuplicatePage={vi.fn()}
          onDeletePage={vi.fn()}
          canDelete
          onShotTagChange={(pageId, patch) => {
            setPages((cur) =>
              cur.map((p) =>
                p.id === pageId
                  ? {
                      ...p,
                      shotType: patch.shotType === null ? undefined : (patch.shotType ?? p.shotType),
                      cameraAngle: patch.cameraAngle === null ? undefined : (patch.cameraAngle ?? p.cameraAngle),
                    }
                  : p,
              ),
            );
          }}
        />
      );
    }

    render(<GridHarness />);
    const coach = screen.getByTestId("storyboard-pacing-coach-bar");
    expect(coach.textContent).toContain("구도 다양성 0%");

    fireEvent.click(screen.getByTestId("storyboard-auto-rhythm-btn"));
    expect(screen.getByTestId("storyboard-pacing-coach-bar").textContent).not.toContain("구도 다양성 0%");

    fireEvent.click(screen.getByTestId("storyboard-auto-rhythm-undo-btn"));
    expect(screen.getByTestId("storyboard-pacing-coach-bar").textContent).toContain("구도 다양성 0%");
  });
});
