// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { PublishSurfaceGuide } from "@/shared/components/publish-surface-guide";

import {
  MANUAL_CROSS_TOOL_CONCEPTS,
  MANUAL_FIVE_STAGE_FLOW,
  preserveManualReturnQuery,
  resolveManualIncomingReturnContext,
  simulateManualExportSpec,
} from "./manual-workbench-model";
import { searchManual } from "./studio-manual-search";
import { StudioManualPage } from "./StudioManualPage";

function renderManual(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio/manual" element={<StudioManualPage />} />
        <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("Manual interactive workbench & bidirectional return flow", () => {
  it("calculates platform slice count, mobile-safe dialogue font size, and CLI dry-run command", () => {
    const naverWeekly = simulateManualExportSpec({
      presetId: "naver-standard",
      canvasWidthPx: 1600,
      canvasHeightPx: 64000,
      panelCount: 55,
    });

    expect(naverWeekly.preset.targetWidthPx).toBe(690);
    expect(naverWeekly.scalePercentText).toBe("43.1%");
    expect(naverWeekly.outputHeightPx).toBe(27600);
    expect(naverWeekly.estimatedSliceCount).toBe(22);
    expect(naverWeekly.minCanvasDialogueFontPx).toBe(56);
    expect(naverWeekly.totalBudgetWarning).toBe(false);
    expect(naverWeekly.cliCommand).toContain("--platform naver --dry-run");

    const heavyAction = simulateManualExportSpec({
      presetId: "global-webtoon",
      canvasWidthPx: 2400,
      canvasHeightPx: 190000,
      panelCount: 95,
    });
    expect(heavyAction.totalBudgetWarning).toBe(true);
    expect(heavyAction.cliCommand).toContain("--platform global --dry-run");
  });

  it("preserves studio workspace return context across manual navigation while rejecting self-loops", () => {
    const incoming = resolveManualIncomingReturnContext(
      "?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link&stageId=art",
    );
    expect(incoming?.returnTo).toBe("/studio/work/ep01");
    expect(incoming?.stageId).toBe("art");

    expect(
      resolveManualIncomingReturnContext(
        "?returnTo=%2Fstudio%2Fmanual%2Fbrushes&intent=manual-deep-link",
      ),
    ).toBeNull();

    const nextHref = preserveManualReturnQuery(
      "/studio/manual/layers#organize",
      "?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link",
    );
    expect(nextHref).toBe(
      "/studio/manual/layers?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link#organize",
    );
    expect(preserveManualReturnQuery("/studio/manual/layers", "")).toBe("/studio/manual/layers");
  });

  it("shows the active workspace return banner on /studio/manual and keeps returnTo across links", () => {
    renderManual("/studio/manual/brushes?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link");

    const banner = screen.getByTestId("manual-origin-return-banner");
    const backLink = within(banner).getByRole("link", { name: /작업하던 화면으로 돌아가기/u });
    expect(backLink.getAttribute("href")).toBe("/studio/work/ep01");

    // 빵부스러기 대신 그림 귀퉁이의 이름표에서 매뉴얼 첫 화면으로 돌아간다.
    fireEvent.keyDown(screen.getByRole("button", { name: /브러시와 지우개, 매뉴얼/u }), { key: "Enter" });
    const breadcrumbHome = screen.getByRole("menuitem", { name: "매뉴얼 첫 화면" });
    expect(breadcrumbHome.getAttribute("href")).toBe(
      "/studio/manual?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link",
    );

    fireEvent.keyDown(breadcrumbHome, { key: "Escape" });
    fireEvent.click(within(banner).getByRole("button", { name: "복귀 안내 닫기", hidden: true }));
    expect(screen.queryByTestId("manual-origin-return-banner")).toBeNull();
  });

  it("renders the export spec simulator inside the export manual article and updates calculations", () => {
    renderManual("/studio/manual/export");

    const simulator = screen.getByTestId("manual-export-spec-simulator");
    expect(within(simulator).getByText(/690px \(43\.1%\)/u)).toBeTruthy();
    expect(within(simulator).getByText("22장")).toBeTruthy();

    fireEvent.click(within(simulator).getByRole("button", { name: /대형 액션 회차/u }));
    expect(within(simulator).getByText("25장")).toBeTruthy();

    fireEvent.change(within(simulator).getByLabelText("목표 연재처 규격"), {
      target: { value: "kakao" },
    });
    expect(within(simulator).getByText(/720px \(30\.0%\)/u)).toBeTruthy();
  });

  it("filters familiar workflow concepts and connects them to manual search", () => {
    // 예전 첫 화면(시작 안내)은 ⋯ → 시작 안내(?view=guide)로 옮겨졌다.
    renderManual("/studio/manual?view=guide");

    const disclosure = screen.getByTestId("manual-translator-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    fireEvent.click(within(disclosure).getByText("클립 스튜디오 · 포토샵 용어 변환표"));
    expect(disclosure.open).toBe(true);

    const translator = screen.getByTestId("manual-cross-tool-translator");
    expect(within(translator).getAllByRole("listitem")).toHaveLength(
      MANUAL_CROSS_TOOL_CONCEPTS.length,
    );

    fireEvent.click(within(translator).getByRole("button", { name: "3D·배경" }));
    expect(within(translator).getAllByRole("listitem")).toHaveLength(3);

    fireEvent.click(within(translator).getByRole("button", { name: "선화 추출 검색" }));
    expect(screen.getByRole("searchbox", { name: "매뉴얼 검색어" })).toHaveProperty(
      "value",
      "선화 추출",
    );
  });

  it("expands everyday compound Korean search terms without breaking category filters", () => {
    expect(searchManual("알파잠금")[0]?.id).toBe("layers");
    expect(searchManual("데생인형")[0]?.id).toBe("character-3d");
    expect(searchManual("컷분할")[0]?.id).toBe("export");
    expect(searchManual("선화추출")[0]?.id).toBe("background-3d");
    expect(searchManual("알파잠금", "three")).toEqual([]);
  });

  it("surfaces a direct return-to-manual link on PublishSurfaceGuide when opened from a manual deep-link", () => {
    render(
      <MemoryRouter
        initialEntries={["/publish?returnTo=%2Fstudio%2Fmanual%2Fexport&intent=manual-deep-link"]}
      >
        <PublishSurfaceGuide surface="serial" />
      </MemoryRouter>,
    );

    const returnLink = screen.getByTestId("publish-guide-manual-return");
    expect(returnLink.getAttribute("href")).toBe("/studio/manual/export");
  });

  it("renders the 5-stage visual compass SVG, tracks checklist progress, and hands off searches", () => {
    expect(MANUAL_FIVE_STAGE_FLOW).toHaveLength(5);
    expect(new Set(MANUAL_FIVE_STAGE_FLOW.map((stage) => stage.id)).size).toBe(5);

    // 예전 첫 화면(시작 안내)은 ⋯ → 시작 안내(?view=guide)로 옮겨졌다.
    renderManual("/studio/manual?view=guide");
    const compass = screen.getByTestId("manual-serial-compass");
    expect(within(compass).getAllByRole("tab")).toHaveLength(5);
    expect(within(compass).getByRole("img", { name: /5단계 웹툰 제작 공정 도식/u })).toBeTruthy();
    expect(screen.getByTestId("manual-serial-progress-readout").textContent).toContain("준비 0/5단계 · 0%");

    fireEvent.click(within(compass).getByRole("tab", { name: /작화·채색·식자/u }));
    fireEvent.click(screen.getByTestId("manual-serial-check-serial-draw"));
    expect(screen.getByTestId("manual-serial-progress-readout").textContent).toContain("준비 1/5단계 · 20%");

    fireEvent.click(within(compass).getByRole("button", { name: "초기화" }));
    expect(screen.getByTestId("manual-serial-progress-readout").textContent).toContain("준비 0/5단계 · 0%");

    fireEvent.click(within(compass).getByRole("button", { name: "WASM64 검색" }));
    expect(screen.getByRole("heading", { level: 1, name: "매뉴얼 검색" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "매뉴얼 검색어" })).toHaveProperty("value", "WASM64");
  });
});
