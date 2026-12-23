// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCompetitorFullSuitePanel } from "./StudioCompetitorFullSuitePanel";

const ASSIST_INPUT = {
  genre: "판타지 액션",
  coreConflict: "봉인된 마검의 각성",
  protagonistName: "서진",
  partnerName: "하윤",
  scriptText: "서진: 반드시 지켜 낸다! [웜즈아이, 로우 앵글]",
};

afterEach(cleanup);

describe("StudioCompetitorFullSuitePanel", () => {
  it.each([
    ["aid-lineart-splitter", "[선 굵기와 레이어] 바깥선은 굵게", "바깥선 3px, 안쪽 선 1px"],
    ["komiko-style-relighting", "[화풍과 빛] 로맨스 판타지 수채화", "빛은 왼쪽 앞 위에서"],
    ["skyreels-sakuga-motion", "[표정과 움직임] 한 컷에", "아래에서 위로 훑기"],
    ["csp5-3d-hand-head-lt", "[손과 고개] 3D 데생 인형", "고개 위로 18°, 오른쪽으로 28°"],
    ["katalist-anifusion-lora", "[칸 나누기] 장소를 보여 주는 컷", "세로로 긴 한 칸"],
    ["turnaround-orthographic-sheet", "[인물 시트] 서진 인물 시트", "왼쪽 옆모습"],
    ["background-perspective-scale", "[배경 원근] 배경의 지평선", "3점 투시"],
    ["speech-bubble-tail-occlusion", "[말풍선 자리] 말풍선은 얼굴과 손을 피해", "서진 · 말풍선 왼쪽 위"],
    ["action-weapon-motion-arc", "[액션 동작] 액션은 준비", "휘두르기 · 잔상 1.8배"],
  ])("%s 탭을 열면 지시를 보여 주고, 쉬운 말 한 줄을 콘티에 넣는다", (tabId, appended, shown) => {
    const onAppend = vi.fn();
    render(<StudioCompetitorFullSuitePanel assistInput={ASSIST_INPUT} onAppendDirectionLine={onAppend} />);
    const tab = screen.getByTestId(`competitor-suite-tab-${tabId}`);
    fireEvent.click(tab);
    expect(tab.getAttribute("aria-pressed")).toBe("true");

    const directions = screen.getByTestId("competitor-suite-directions");
    expect(directions.textContent).toContain(shown);
    fireEvent.click(within(directions).getByRole("button", { name: "콘티 지시문에 추가" }));
    expect(onAppend).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(appended));
  });

  it("화풍을 바꾸면 그 화풍의 안내와 색을 보여 준다", () => {
    render(<StudioCompetitorFullSuitePanel assistInput={ASSIST_INPUT} onAppendDirectionLine={() => {}} />);
    fireEvent.click(screen.getByTestId("competitor-suite-tab-komiko-style-relighting"));
    fireEvent.change(screen.getByRole("combobox", { name: "화풍" }), { target: { value: "classic-bw-screentone" } });
    const text = screen.getByTestId("competitor-suite-directions").textContent ?? "";
    expect(text).toContain("흑백 만화 톤: 색 없이");
    expect(text).toContain("#AAAAAA");
    expect(text).not.toMatch(/\d{4}K/u);
  });

  it("아래에 컷 연출 지시 묶음도 함께 보여 준다", () => {
    render(<StudioCompetitorFullSuitePanel assistInput={ASSIST_INPUT} onAppendDirectionLine={() => {}} />);
    const suite = screen.getByTestId("studio-phase6-ecosystem-suite-panel");
    fireEvent.click(within(suite).getByTestId("phase6-ecosystem-tab-tooncrafter-krita-stitch"));
    expect(within(suite).getByTestId("phase6-ecosystem-tab-tooncrafter-krita-stitch").getAttribute("aria-pressed")).toBe("true");
  });
});
