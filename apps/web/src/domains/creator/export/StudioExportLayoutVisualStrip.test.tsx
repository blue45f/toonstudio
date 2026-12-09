// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { StudioExportLayoutVisualStrip } from "./StudioExportLayoutVisualStrip";

afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("실제 형식이 지원하는 범위만 알리는 내보내기 안내", () => {
  it.each(["png", "jpg", "webp"])("%s도 편집 레이어 보존이나 자동 분할 완료를 주장하지 않는다", (exportFormat) => {
    render(<StudioExportLayoutVisualStrip exportFormat={exportFormat} exportPresetId="instagram-square" pageCount={6} />);
    const strip = screen.getByTestId("export-layout-visual-strip");
    expect(strip.hasAttribute("open")).toBe(false);
    expect(strip.textContent).toContain(`6p / ${exportFormat.toUpperCase()}`);
    const toggle = strip.querySelector("summary");
    if (!toggle) throw new Error("파일 안내 펼침 누락");
    fireEvent.click(toggle);
    expect(strip.hasAttribute("open")).toBe(true);
    expect(strip.textContent).toContain("편집 레이어는 보존하지 않아요");
    expect(strip.textContent).not.toMatch(/9:16|말풍선 회피|레이어·투명도 보존|자름 방지/u);
    expect(strip.querySelector("[data-format-supports-transparency]")?.getAttribute("data-format-supports-transparency")).toBe(String(exportFormat !== "jpg"));
    if (exportFormat === "jpg") expect(strip.textContent).toContain("JPG는 불투명 이미지");
    else expect(strip.textContent).toContain("적용 여부는 배경 설정");
  });

  it("선택된 규격의 비율을 추정하지 않고 실제 게시 설정으로 안내한다", () => {
    const view = render(<StudioExportLayoutVisualStrip exportFormat="png" exportPresetId={null} pageCount={1} />);
    expect(screen.getByTestId("export-layout-visual-strip").textContent).not.toContain("선택한 플랫폼");
    view.rerender(<StudioExportLayoutVisualStrip exportFormat="png" exportPresetId="instagram-portrait" pageCount={1} />);
    expect(screen.getByTestId("export-layout-visual-strip").textContent).toContain("‘게시 준비’에서 확인");
    expect(screen.getByTestId("export-layout-visual-strip").textContent).not.toMatch(/9:16|1:1|4:5/u);
  });

  it("알 수 없는 형식을 지원되는 투명 이미지로 잘못 표시하지 않는다", () => {
    render(<StudioExportLayoutVisualStrip exportFormat="unknown" exportPresetId={null} pageCount={1} />);
    expect(screen.getByTestId("export-layout-visual-strip").textContent).toContain("이 형식의 지원 범위를 확인");
    expect(screen.getByTestId("export-layout-visual-strip").textContent).not.toContain("투명 배경 지원");
  });

  it("영문 형식 안내에서도 평탄화와 JPG 미지원 사실을 유지한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioExportLayoutVisualStrip exportFormat="jpg" exportPresetId={null} pageCount={2} />);
    const strip = screen.getByTestId("export-layout-visual-strip");
    expect(strip.textContent).toContain("Editable layers are not preserved");
    expect(strip.textContent).toContain("JPG is opaque");
  });
});
