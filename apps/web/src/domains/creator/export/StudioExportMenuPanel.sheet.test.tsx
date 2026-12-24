// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { matchPredictableActionEntry } from "@/shared/components/predictable-action-previews";
import { useI18n } from "@/shared/lib/i18n-core";
import { composeThumbPage } from "../workspace/master-page";
import { resetStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import { resetStudioPdfPrintSpecDraft } from "./studio-export-print-spec";
import { StudioExportedStageContext, type StudioExportedStage } from "./studio-exported-look";
import { StudioExportMenuPanel, type StudioExportMenuPanelProps } from "./StudioExportMenuPanel";

import type { El } from "../studio-element-model";

const blankPage = { id: "p1", elements: [], bg: "#ffffff" };
const drawnPage = { id: "p1", bg: "#ffffff", elements: [{ id: "stroke-1", type: "path", x: 0, y: 0, width: 10, height: 10 }] };

function panelProps(overrides: Partial<StudioExportMenuPanelProps> = {}): StudioExportMenuPanelProps {
  return {
    canvasWidth: 800, canvasHeight: 1200, exportScale: 1, exportFormat: "png",
    exportTransparent: false, exportPresetId: null, isExporting: false,
    watermark: { enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 },
    exportTitle: "첫 원고", pageCount: 1, pageLabels: ["1"],
    setExportScale: vi.fn(), setExportFormat: vi.fn(), setExportTransparent: vi.fn(),
    setExportPresetId: vi.fn(), setWatermark: vi.fn(), onCopyToClipboard: vi.fn(),
    onDownloadCurrentPage: vi.fn(), capturePagesForPreset: vi.fn(async () => []),
    onRequestCloseAndReturn: vi.fn(),
    ...overrides,
  };
}

function panel(): HTMLElement {
  const element = document.querySelector("[data-studio-export-menu-panel]");
  if (!(element instanceof HTMLElement)) throw new Error("내보내기 패널 누락");
  return element;
}

beforeEach(() => {
  resetStudioExportGeometryDraft(); resetStudioPdfPrintSpecDraft();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); useI18n.setState({ lang: "ko" }); });

describe("폰 내보내기 시트: 누르면 바로 내려받기", () => {
  it("시트 이름은 '내보내기' 하나이고 닫기는 머리의 X 하나뿐이다", () => {
    const props = panelProps();
    render(<StudioExportMenuPanel {...props} />);
    const heading = screen.getByRole("heading", { name: "내보내기" });
    expect(heading.closest("[data-studio-export-sheet-header]")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: /이미지로 저장|출력 설정/u })).toBeNull();
    const closeButtons = within(panel()).getAllByRole("button", { name: /닫기/u });
    expect(closeButtons).toHaveLength(1);
    expect(closeButtons[0]!.getAttribute("aria-label")).toBe("닫기");
    // 닫기 X에 "내보내기" 동작 안내 말풍선이 붙지 않는다(대화상자 이름이 이미 "내보내기").
    expect(matchPredictableActionEntry(closeButtons[0]!)).toBeUndefined();
    fireEvent.click(closeButtons[0]!);
    expect(props.onRequestCloseAndReturn).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "내보내기" }).getAttribute("data-studio-export-basic")).toBe("true");
  });

  it("내려받기 단추는 시트 맨 끝에 바닥으로 붙는 행동 줄이고, 화면의 유일한 채움 단추다", () => {
    render(<StudioExportMenuPanel {...panelProps({ dialoguePages: [drawnPage] })} />);
    const download = screen.getByRole("button", { name: "PNG로 내려받기" });
    const bar = download.closest("[data-studio-export-primary-action]");
    expect(bar).not.toBeNull();
    expect(bar?.parentElement).toBe(panel());
    expect(panel().lastElementChild).toBe(bar);
    expect(bar?.className).toMatch(/\bsticky\b/u);
    expect(bar?.className).toContain("safe-area-inset-bottom");
    expect(download.className).toMatch(/\bmin-h-11\b/u);
    const filled = Array.from(panel().querySelectorAll("button")).filter((button) => /(^|\s)bg-accent(\s|$)/u.test(button.className));
    expect(filled).toEqual([download]);
    expect(screen.queryByText("빈 페이지예요")).toBeNull();
  });

  it("빈 페이지면 막지 않고 내려받기 옆에 '빈 페이지예요' 한 줄을 붙인다", () => {
    const props = panelProps({ dialoguePages: [blankPage] });
    render(<StudioExportMenuPanel {...props} />);
    const download = screen.getByRole("button", { name: "PNG로 내려받기" });
    const note = screen.getByText("빈 페이지예요");
    expect(note.closest("[data-studio-export-primary-action]")).toBe(download.closest("[data-studio-export-primary-action]"));
    expect(download.getAttribute("aria-describedby")).toBe(note.id);
    expect(download.hasAttribute("disabled")).toBe(false);
    fireEvent.click(download);
    expect(props.onDownloadCurrentPage).toHaveBeenCalledOnce();
    expect(screen.getAllByText("빈 페이지예요")).toHaveLength(1);
  });

  it("그린 것이 없어도 전체 페이지 공통 요소가 나가면 비었다고 하지 않는다", () => {
    const logo = { id: "logo", type: "text", text: "로고", x: 0, y: 0, width: 100, fill: "#111111", fontSize: 20, rotation: 0 } as El;
    const stage: StudioExportedStage = { compose: (page) => composeThumbPage({ elements: [logo] }, page), theme: "soft" };
    render(<StudioExportedStageContext.Provider value={stage}><StudioExportMenuPanel {...panelProps({ dialoguePages: [blankPage] })} /></StudioExportedStageContext.Provider>);
    expect(screen.queryByText("빈 페이지예요")).toBeNull();
    expect(screen.getByTestId("studio-export-visibility-badges").textContent).toContain("요소 1개");
  });

  it("내보낼 모습은 큰 그림으로 시작해 한 줄로 접을 수 있고, 색 코드 대신 '흰 배경'을 쓴다", () => {
    render(<StudioExportMenuPanel {...panelProps({ dialoguePages: [blankPage] })} />);
    const toggle = screen.getByRole("button", { name: /내보낼 모습/u });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("studio-export-preview-canvas").closest("details")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("흰 배경");
    expect(panel().textContent).not.toMatch(/출력 합성 미리보기|지정 배경|#ffffff|편집 오버레이|출력 요소/u);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel().textContent).toContain("안내선은 빼고 내보내요");
  });

  it("출처 표시·영수증·목업·교환 형식은 '더 많은 형식과 표시' 접힘 안에 그대로 있다", () => {
    render(<StudioExportMenuPanel {...panelProps({ exportCurrentPageToPsd: vi.fn(), exportCurrentPageToSvg: vi.fn() })} />);
    const more = document.querySelector('[data-studio-export-section="exchange"]');
    if (!(more instanceof HTMLDetailsElement)) throw new Error("더 많은 형식 접힘 누락");
    expect(more.open).toBe(false);
    expect(more.querySelector("summary")?.textContent).toContain("더 많은 형식과 표시");
    expect(more.querySelector("summary")?.textContent).toContain("출처 표시, 목업, 다른 프로그램용 파일");
    for (const testId of ["export-c2pa-embed-checkbox", "export-c2pa-source-select", "export-c2pa-sidecar-btn", "export-open-mockup-composer-btn"]) {
      expect(screen.getByTestId(testId).closest("details")).toBe(more);
    }
    for (const name of [/^PSD/u, /^SVG \(벡터/u, /^CBZ/u, /^ORA$/u]) {
      expect(within(more).getByRole("button", { name, hidden: true })).toBeTruthy();
    }
    expect(screen.getByTestId("export-c2pa-embed-checkbox").closest("label")?.textContent).toMatch(/AI 학습 거부 표시 넣기 \(C2PA · TDM Opt-Out\)/u);
  });

  it("목업 창은 시트 머리·바닥 행동 줄에 가리지 않게 시트 밖에 뜨되, 바깥 누름 닫기에는 시트 안으로 보인다", async () => {
    render(<StudioExportMenuPanel {...panelProps()} />);
    fireEvent.click(screen.getByTestId("export-open-mockup-composer-btn"));
    // 지연 로드 창이라 기계가 바쁘면 기본 1초를 넘길 수 있다.
    const dialog = await screen.findByTestId("studio-mockup-composer-dialog", {}, { timeout: 10_000 });
    expect(panel().contains(dialog)).toBe(false);
    expect(dialog.closest("[data-studio-export-menu-panel]")).not.toBeNull();
    expect(dialog.className).toContain("z-[110]");
    fireEvent.click(within(dialog).getByTestId("mockup-dialog-close-btn"));
    expect(screen.queryByTestId("studio-mockup-composer-dialog")).toBeNull();
  });

  it("영어에서도 같은 이름과 같은 순서를 쓰고 첫 화면에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioExportMenuPanel {...panelProps({ dialoguePages: [blankPage] })} />);
    expect(screen.getByRole("heading", { name: "Export" })).toBeTruthy();
    const close = screen.getByRole("button", { name: "Close" });
    expect(matchPredictableActionEntry(close)).toBeUndefined();
    expect(screen.getByRole("button", { name: "Download PNG" })).toBeTruthy();
    expect(screen.getByText("This page is empty")).toBeTruthy();
    const firstScreen = [
      panel().querySelector("[data-studio-export-sheet-header]"),
      panel().querySelector("[data-studio-export-basic] > .studio-export-live-preview"),
      panel().querySelector("[data-studio-export-output-summary] dl"),
      panel().querySelector("[data-studio-export-primary-action]"),
      panel().querySelector('[data-studio-export-section="appearance"] > summary'),
      panel().querySelector('[data-studio-export-section="exchange"] > summary'),
      panel().querySelector('[data-studio-export-section="range"] > summary'),
    ].map((element) => element?.textContent ?? "").join(" ");
    expect(firstScreen).not.toMatch(/[가-힣]/u);
  });
});
