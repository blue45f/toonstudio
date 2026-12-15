// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StoryColorImportControls } from "./StoryColorImportControls";
import { StoryColorLineartControls } from "./StoryColorLineartControls";
import type { StoryColorSharedAsset } from "./story-color-imports";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const asset: StoryColorSharedAsset = { id: "asset-source", name: "실제 에셋", contentHash: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", byteSize: 1024, mimeType: "image/png", width: 160, height: 80, createdAt: 1, kind: "ai", rights: { sourceKind: "ai-generated", sourceId: "original-provider-id", licenseId: "license-record", licenseLabel: "보관 출처", licenseUrl: null, attributionRequired: true, attributionText: "출처 표시", rightsConfirmed: true } };
function imports(disabled = false) {
  const callbacks = { onClipboard: vi.fn(), onPasteFiles: vi.fn(), onBrowse: vi.fn(), onAsset: vi.fn() };
  render(<StoryColorImportControls disabled={disabled} assets={[asset]} {...callbacks} />);
  fireEvent.click(screen.getByText("클립보드·기기 공용 에셋 가져오기")); return callbacks;
}
describe("추가 채색 입력과 별도 로컬 선화 컨트롤", () => {
  it("명시적인 클립보드/에셋 클릭만 읽기 액션을 시작하고 원본 객체를 선택한다", () => {
    const h = imports(); expect(h.onClipboard).not.toHaveBeenCalled(); expect(h.onBrowse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "클립보드 이미지 읽기" })); expect(h.onClipboard).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "기기 공용 에셋 목록 읽기" })); expect(h.onBrowse).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "실제 에셋 실제 원본 가져오기" })); expect(h.onAsset).toHaveBeenCalledWith(asset);
    fireEvent.change(screen.getByLabelText("에셋 이름·라이선스 검색"), { target: { value: "없는 이름" } }); expect(screen.queryByRole("button", { name: "실제 에셋 실제 원본 가져오기" })).toBeNull();
  });
  it("붙여넣기 이미지 파일만 넘기고 텍스트 URL은 입력으로 만들지 않는다", () => {
    const h = imports(), file = new File(["실제 바이트 검증은 별도 source 시험"], "붙여넣기.png", { type: "image/png" }), area = screen.getByLabelText("이미지 붙여넣기 영역");
    fireEvent.paste(area, { clipboardData: { files: [file] } }); expect(h.onPasteFiles).toHaveBeenCalledWith([file]); h.onPasteFiles.mockClear();
    fireEvent.paste(area, { clipboardData: { files: [], getData: () => "https://example.invalid/image.png" } }); expect(h.onPasteFiles).not.toHaveBeenCalled();
  });
  it("처리 중에는 새 클립보드·목록·원본 선택을 잠근다", () => {
    const h = imports(true);
    for (const button of screen.getAllByRole("button")) expect(button.matches(":disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "클립보드 이미지 읽기" })); expect(h.onClipboard).not.toHaveBeenCalled();
  });
  it("추출 방법·임계값을 실제 액션에 전달하며 AI 의미 분리로 표시하지 않는다", () => {
    const extract = vi.fn(); render(<StoryColorLineartControls disabled={false} onExtract={extract} />); fireEvent.click(screen.getByText("별도 로컬 선화 추출"));
    fireEvent.change(screen.getByLabelText("로컬 추출 방식"), { target: { value: "sobel-edge" } }); fireEvent.change(screen.getByLabelText("추출 임계값 (16~245)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "실제 선화 PNG·원본 ZIP 만들기" })); expect(extract).toHaveBeenCalledWith("sobel-edge", 100);
    expect(screen.getByText(/의미적으로 구분하는 AI가 아니며/u)).toBeTruthy();
  });
});
