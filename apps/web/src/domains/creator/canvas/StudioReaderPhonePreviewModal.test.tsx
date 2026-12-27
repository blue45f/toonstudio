// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  StudioReaderPhonePreviewModal,
  StudioReaderPhoneWidthChips,
  type ReaderPreviewWidthId,
} from "./StudioReaderPhonePreviewModal";

function Harness({ isEmpty = false }: { isEmpty?: boolean }) {
  const [widthId, setWidthId] = useState<ReaderPreviewWidthId>("narrow");
  return (
    <div>
      <StudioReaderPhoneWidthChips value={widthId} onChange={setWidthId} />
      <StudioReaderPhonePreviewModal widthId={widthId} isEmpty={isEmpty}>
        <div data-testid="reader-child">컷 미리보기 본문</div>
      </StudioReaderPhonePreviewModal>
    </div>
  );
}

describe("StudioReaderPhonePreviewModal", () => {
  afterEach(() => {
    cleanup();
  });

  it("폰 375px · 태블릿 768px · 와이드 폭 전환 칩과 폰 베젤이 정확히 연동된다", () => {
    render(<Harness />);

    const phoneBtn = screen.getByRole("button", { name: "폰 375px" });
    const tabletBtn = screen.getByRole("button", { name: "태블릿 768px" });
    const wideBtn = screen.getByRole("button", { name: "와이드" });

    expect(phoneBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("reader-phone-bezel").dataset.readerViewportWidth).toBe("375");
    expect(screen.getByTestId("reader-phone-notch")).toBeTruthy();
    expect(screen.getByTestId("reader-phone-safe-area")).toBeTruthy();
    expect(screen.getByTestId("reader-phone-home-indicator")).toBeTruthy();

    fireEvent.click(tabletBtn);
    expect(tabletBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("reader-phone-bezel")).toBeNull();
    expect(screen.getByTestId("reader-viewport-frame").dataset.readerViewportWidth).toBe("768");

    fireEvent.click(wideBtn);
    expect(wideBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("reader-viewport-frame").dataset.readerViewportWidth).toBe("1024");

    fireEvent.click(phoneBtn);
    expect(screen.getByTestId("reader-phone-bezel").dataset.readerViewportWidth).toBe("375");
  });

  it("빈 상태에서 삽화 로드에 실패하면 폴백 아이콘 영역으로 전환한다", () => {
    render(<Harness isEmpty />);

    const img = screen.getByRole("img", {
      name: /세로 스크롤 원고와 독자 미리보기 기기/,
    }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-reader-phone.webp");
    expect(img.getAttribute("width")).toBe("1280");
    expect(img.getAttribute("height")).toBe("720");

    fireEvent.error(img);
    expect(screen.getByTestId("reader-phone-empty-fallback")).toBeTruthy();
  });
});
