// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketWebtoon3dViewerModal } from "./MarketWebtoon3dViewerModal";

afterEach(() => {
  cleanup();
});

describe("MarketWebtoon3dViewerModal", () => {
  it("renders null when open is false", () => {
    const markup = renderToStaticMarkup(
      <MarketWebtoon3dViewerModal open={false} onClose={() => {}} assetTitle="테스트 에셋" />,
    );
    expect(markup).toBe("");
  });

  it("renders 3D interactive viewer controls and localized stats when open is true", () => {
    const markup = renderToStaticMarkup(
      <MarketWebtoon3dViewerModal
        open={true}
        onClose={() => {}}
        assetTitle="황실 대연회장 3D"
        format="glb"
        triangleCount={65000}
        vertexCount={42000}
        onImportToStudio={() => {}}
      />,
    );

    expect(markup).toContain("황실 대연회장 3D · 3D 렌더 모드 예시");
    expect(markup).toContain("삼각형 65,000개");
    expect(markup).toContain("정점 42,000개");
    expect(markup).not.toContain("Triangles:");
    expect(markup).not.toContain("Vertices:");
    expect(markup).not.toContain("transition-all");
    expect(markup).toContain("컬러 텍스처");
    expect(markup).toContain("웹툰 은선");
    expect(markup).toContain("셀 셰이딩");
    expect(markup).toContain("흑백 명암");
    expect(markup).toContain("주간");
    expect(markup).toContain("노을");
    expect(markup).toContain("야경");
    expect(markup).toContain("Studio에서 확인하기");
  });

  it("handles Escape, backdrop click, inert background, 44px controls, and focus return", () => {
    const onClose = vi.fn();
    function Harness({ open }: { readonly open: boolean }) {
      return (
        <div>
          <main data-testid="background-main">
            <button type="button" data-testid="viewer-trigger">
              3D 보기
            </button>
          </main>
          <MarketWebtoon3dViewerModal
            open={open}
            onClose={onClose}
            assetTitle="테스트 3D"
            triangleCount={1200}
            vertexCount={800}
            onImportToStudio={vi.fn()}
          />
        </div>
      );
    }

    const { rerender } = render(<Harness open={false} />);
    const trigger = screen.getByTestId("viewer-trigger");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(<Harness open={true} />);
    const dialog = screen.getByTestId("market-webtoon-3d-viewer-modal");
    const closeBtn = screen.getByRole("button", { name: "3D 뷰어 닫기" });
    expect(document.activeElement).toBe(closeBtn);
    expect(closeBtn.className).toContain("min-h-11");
    expect(closeBtn.className).toContain("min-w-11");
    expect(screen.getByTestId("background-main").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByTestId("background-main").hasAttribute("inert")).toBe(true);

    for (const btn of screen.getAllByRole("button")) {
      expect(btn.className).toContain("min-h-11");
    }

    // Backdrop click closes, inner dialog click does not
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    fireEvent.click(screen.getByText(/테스트 3D · 3D 렌더 모드 예시/));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("market-webtoon-3d-viewer-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(<Harness open={false} />);
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByTestId("background-main").getAttribute("aria-hidden")).toBeNull();
  });
});
