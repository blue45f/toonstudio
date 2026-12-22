// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioPageDnd } from "../project/page-dnd";
import { StudioStoryboardGridPanel, type StoryboardGridPage } from "../planning/StudioStoryboardGridPanel";
import { analyzeTensionMap, tensionCutsFromStoryboardPlan } from "../assistant/webtoon-tension-map";
import { describeTensionPoint } from "../assistant/webtoon-tension-text";
import { analyzeWebtoonDialogueReadability } from "../lettering/studio-dialogue-suggest";
import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";
import { StudioContiScrollSimulatorStrip } from "./StudioContiScrollSimulatorStrip";

import { useI18n } from "@/shared/lib/i18n";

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

const previousLanguage = useI18n.getState().lang;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

const SCRIPT = '비 오는 골목에 민지가 서 있다.\n준호가 주먹을 날린다!\n민지: "괜찮아?"\n준호가 고개를 끄덕인다.';

function renderPreview(script: string) {
  const director = new StudioAiStoryboardDirector();
  const result = director.direct(script);
  const plan = director.toStudioStoryboardPlan(result);
  render(<StudioContiScrollSimulatorStrip storyboardResult={result} plan={plan} />);
  return { result, plan };
}
function EnglishPreview() {
  const director = new StudioAiStoryboardDirector();
  const result = director.direct('Mina: "Where are you going?" Jun: "Home."\nNarration: The rain stopped.\nThe door opens.');
  return <StudioContiScrollSimulatorStrip storyboardResult={result} plan={director.toStudioStoryboardPlan(result)} />;
}
const phone = () => screen.getByRole("region", { name: "휴대폰 한 화면 미리보기" });
const cutRows = () => within(phone()).getAllByRole("listitem");
const tensionPoints = () => within(screen.getByRole("group", { name: "컷별 긴장도 곡선" })).getAllByRole("button");

describe("콘티 세로 스크롤 미리보기", () => {
  it("장면이 다르면 긴장도도 다르게, 텐션 맵과 같은 값으로 보여 준다", () => {
    const { result } = renderPreview(SCRIPT);
    const { cuts } = analyzeTensionMap(tensionCutsFromStoryboardPlan(result.cuts));
    expect(tensionPoints().map((point) => point.getAttribute("aria-label"))).toEqual(cuts.map(describeTensionPoint));
    expect(cuts[1]!.tension).toBeGreaterThan(cuts[0]!.tension);
    expect(screen.getByText(/최고 \d\.\d\d\(컷 2\)/u)).toBeTruthy();
    expect(screen.getByText(/독자 반응을 예측하는 값이 아니에요/u)).toBeTruthy();
  });

  it("컷과 여백을 콘티가 정한 높이대로 줄여 그린다", () => {
    const { plan } = renderPreview(SCRIPT);
    const ratios = (selector: string) => cutRows().map((row) => row.querySelector<HTMLElement>(selector)?.style.aspectRatio);
    expect(ratios("[data-cut-frame]")).toEqual(plan.shots.map(({ estimatedHeightPx }) => `800 / ${estimatedHeightPx}`));
    expect(ratios("[data-cut-gap]")).toEqual(plan.shots.map(({ scrollGapAfterPx }) => `800 / ${scrollGapAfterPx}`));
    expect(cutRows()[0]!.textContent).toContain(`여백 ${plan.shots[0]!.scrollGapAfterPx}px`);
    expect(screen.getByText(/최소 200px, 장면이 바뀌면 600px/u)).toBeTruthy();
  });

  it("샷과 앵글을 코드가 아니라 이름으로 적고, 장면과 말풍선을 따로 보여 준다", () => {
    renderPreview('준호가 주먹을 날린다! "비켜!"\n나레이션: 비가 그쳤다.');
    const [first, last] = cutRows();
    expect(first!.textContent).toContain("풀 샷 · 로우 앵글");
    expect(first!.textContent).not.toMatch(/full-shot|low-angle/u);
    expect(within(first!).getByText("준호가 주먹을 날린다!")).toBeTruthy();
    expect(within(first!).getByText("“비켜!”")).toBeTruthy();
    expect(within(last!).getByText("(비가 그쳤다.)")).toBeTruthy();
  });

  it("나누면 좋은 대사를 컷 카드와 같은 기준으로 알린다", () => {
    const long = "네가 떠난 뒤로 나는 매일 이 자리에서 너를 기다리고 있었어.";
    renderPreview(`민지: "${long}"\n준호: "미안해."`);
    const { charCount, recommendedBubbleCount } = analyzeWebtoonDialogueReadability(long);
    expect(recommendedBubbleCount).toBe(2);
    expect(within(cutRows()[0]!).getByText(`${charCount}자 · 권장 말풍선 2개`)).toBeTruthy();
    expect(cutRows()[1]!.textContent).not.toContain("권장 말풍선");
  });

  it("곡선에서 컷을 고르면 미리보기가 그 컷으로 간다", () => {
    renderPreview(SCRIPT);
    Object.defineProperty(cutRows()[2]!, "offsetTop", { value: 640 });
    expect(cutRows().filter((row) => row.getAttribute("aria-current"))).toEqual([]);
    fireEvent.click(tensionPoints()[2]!);
    expect(phone().scrollTop).toBe(640);
    expect(cutRows().map((row) => row.getAttribute("aria-current"))).toEqual([null, null, "true", null]);
  });

  it("대본을 줄여 고른 컷이 없어지면 다시 가장 높은 컷을 고른다", () => {
    const director = new StudioAiStoryboardDirector();
    const preview = (script: string) => {
      const result = director.direct(script);
      return <StudioContiScrollSimulatorStrip storyboardResult={result} plan={director.toStudioStoryboardPlan(result)} />;
    };
    const { rerender } = render(preview(SCRIPT));
    fireEvent.click(tensionPoints()[3]!);
    rerender(preview("준호가 주먹을 날린다!\n문이 닫힌다."));
    expect(screen.getByText(/최고 \d\.\d\d\(컷 1\)/u)).toBeTruthy();
    expect(tensionPoints().map((point) => point.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(cutRows().filter((row) => row.getAttribute("aria-current"))).toEqual([]);
  });

  it("한 컷에서 대답한 인물도 세고, 고른 인물이 나오는 컷을 글로도 알린다", () => {
    renderPreview('민지: "어디 가?" 준호: "집에 가."\n민지: "같이 가."\n나레이션: 비가 그쳤다.');
    const people = within(screen.getByRole("group", { name: "인물이 나오는 컷 찾기" }));
    expect(people.getAllByRole("button").map((button) => button.textContent)).toEqual(["민지 2컷", "준호 1컷"]);
    expect(within(phone()).getByText("“어디 가?”")).toBeTruthy();
    expect(within(phone()).getByText("“집에 가.”")).toBeTruthy();

    fireEvent.click(people.getByRole("button", { name: /민지/u }));
    expect(screen.getByRole("status").textContent).toBe("민지: 컷 1, 2");
    fireEvent.click(people.getByRole("button", { name: /준호/u }));
    expect(screen.getByRole("status").textContent).toBe("준호: 컷 1");
    fireEvent.click(people.getByRole("button", { name: /준호/u }));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("영어 화면에는 한국어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<EnglishPreview />);
    expect(container.textContent).toContain("Vertical scroll preview");
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    for (const element of container.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label")).not.toMatch(/[가-힣]/u);
    }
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
