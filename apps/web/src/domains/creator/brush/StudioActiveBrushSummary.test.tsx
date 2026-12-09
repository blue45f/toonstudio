// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioActiveBrushSummary } from "../StudioActiveBrushSummary";

afterEach(cleanup);

const commonProps = {
  color: "#111111",
  opacity: 0.94,
  stabilizer: 6,
  stabilizerMode: "adaptive" as const,
  strokeWidth: 26,
};

describe("StudioActiveBrushSummary", () => {
  it("renders exact core runtime semantics without loading the full catalogue", () => {
    render(
      <StudioActiveBrushSummary
        {...commonProps}
        brushId="pen"
        brushName="펜(매끈)"
      />
    );

    const summary = screen.getByText("펜(매끈)").closest("[data-studio-active-brush-summary]");
    expect(summary?.getAttribute("data-studio-brush-metadata-state")).toBe("ready");
    expect(summary?.getAttribute("aria-busy")).toBeNull();
    expect(summary?.getAttribute("data-studio-brush-runtime-id")).toBe("pen");
    expect(summary?.getAttribute("data-studio-brush-runtime-engine")).toBe("causal-ink");
    expect(summary?.getAttribute("data-studio-brush-runtime-tip")).toBe("round");
    expect(summary?.getAttribute("data-studio-brush-runtime-texture")).toBe("none");
    expect(summary?.getAttribute("data-studio-brush-runtime-dynamics")).toBe("causal-pressure");
    expect(summary?.getAttribute("data-studio-brush-semantic-source")).toBe("runtime-contract");
    expect(screen.getByText("펜·잉크 · 원형 촉")).toBeTruthy();
    expect(screen.getByText("매끈 · 필압 추종")).toBeTruthy();
  });

  it("uses the true angled-ribbon tip instead of a preview-style fallback", () => {
    render(
      <StudioActiveBrushSummary
        {...commonProps}
        brushId="brush"
        brushName="브러시"
      />
    );

    const summary = screen.getByText("브러시").closest("[data-studio-active-brush-summary]");
    expect(summary?.getAttribute("data-studio-brush-runtime-engine")).toBe("angled-ribbon");
    expect(summary?.getAttribute("data-studio-brush-runtime-tip")).toBe("angled-ribbon");
    expect(summary?.getAttribute("data-studio-brush-runtime-dynamics")).toBe("ribbon-pressure");
    expect(screen.getByText(/방향성 리본 촉/u)).toBeTruthy();
    expect(screen.getByText("매끈 · 리본 필압")).toBeTruthy();
    expect(screen.queryByText(/브러시 · 원형 촉/u)).toBeNull();
  });

  it("shows the preset sample distinctly from the actual width, color, and opacity", () => {
    render(<StudioActiveBrushSummary {...commonProps} brushId="pencil-grain" brushName="그레인 연필" />);
    const name = screen.getByText("그레인 연필");
    const summary = name.closest("[data-studio-active-brush-summary]");
    const image = summary?.querySelector<HTMLImageElement>('img[data-studio-brush-preview-kind="captured-stroke"]');
    expect(image?.getAttribute("src")).toBe("/assets/studio/brush-samples/pencil-grain.png");
    expect(image?.alt).toBe("");
    expect(screen.getByText("프리셋 획 견본")).toBeTruthy();
    expect(screen.getByText("26px")).toBeTruthy();
    expect(screen.getByText("농도 94%")).toBeTruthy();
    expect(summary?.getAttribute("title")).toContain("프리셋의 렌더 방식");
    expect(summary?.getAttribute("title")).not.toContain("실제 엔진");
  });

  it("opens the captured pixels without changing the active brush or its settings", async () => {
    render(<StudioActiveBrushSummary {...commonProps} brushId="pencil-grain" brushName="그레인 연필" />);
    const trigger = screen.getByRole("button", { name: "그레인 연필 프리셋 획 견본 확대" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(trigger);
    const modal = screen.getByRole("dialog", { name: "브러시 획 견본" });
    const fit = within(modal).getByRole("button", { name: "전체 획" });
    expect(fit.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(modal).getByRole("button", { name: "원본 크기" }));
    const image = within(modal).getByRole("img", { name: "그레인 연필의 흰 종이 위 확정 획" });
    expect(image.getAttribute("width")).toBe("608");
    expect(image.getAttribute("height")).toBe("244");
    expect(within(modal).getByRole("region").getAttribute("tabindex")).toBe("0");
    fireEvent.error(image);
    expect(within(modal).getByRole("status").textContent).toContain("현재 브러시는 계속 사용할 수 있어요");
    await act(async () => { fireEvent.click(within(modal).getByRole("button", { name: "획 견본 닫기" })); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("26px")).toBeTruthy();
  });

  it("keeps the captured sample and live values outside collapsed metadata without resetting settings", () => {
    const props = { ...commonProps, brushId: "pencil-grain", brushName: "그레인 연필", compact: true };
    const view = render(<StudioActiveBrushSummary {...props} />);
    const details = screen.getByText("브러시 특징").closest("details");
    expect(details?.open).toBe(false);
    const sample = screen.getByRole("button", { name: "그레인 연필 프리셋 획 견본 확대" });
    expect(sample.closest("details")).toBeNull();
    expect(screen.getByText("26px").closest("details")).toBeNull();
    expect(screen.getByText("농도 94%").closest("details")).toBeNull();
    fireEvent.click(screen.getByText("브러시 특징"));
    expect(details?.open).toBe(true);
    expect(details?.querySelector("[data-studio-brush-runtime-chip]")).not.toBeNull();
    view.rerender(<StudioActiveBrushSummary {...props} strokeWidth={12} opacity={0.4} />);
    expect(details?.open).toBe(true);
    expect(screen.getByText("12px")).toBeTruthy();
    expect(screen.getByText("농도 40%")).toBeTruthy();
    fireEvent.click(screen.getByText("브러시 특징"));
    expect(details?.open).toBe(false);
    expect(screen.getByText("12px")).toBeTruthy();
    expect(sample.querySelector("img")?.getAttribute("src")).toBe("/assets/studio/brush-samples/pencil-grain.png");
  });

  it("does not hide deferred metadata readiness in the compact disclosure", async () => {
    render(<StudioActiveBrushSummary {...commonProps} compact brushId="heart-stamp" brushName="하트 도장" />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("정보 불러오는 중");
    expect(status.closest("details")).toBeNull();
    await act(() => vi.dynamicImportSettled());
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("하트 도장").closest("[data-studio-active-brush-summary]")?.getAttribute("data-studio-brush-metadata-state")).toBe("loaded");
  });

  it("uses an honest loading state before resolving deferred pro metadata", async () => {
    render(
      <StudioActiveBrushSummary
        {...commonProps}
        brushId="heart-stamp"
        brushName="하트 도장"
      />
    );

    const summary = screen.getByText("하트 도장").closest("[data-studio-active-brush-summary]");
    expect(summary?.getAttribute("data-studio-brush-metadata-state")).toBe("loading");
    expect(summary?.getAttribute("aria-busy")).toBe("true");
    expect(summary?.getAttribute("data-studio-brush-semantic-source")).toBe("preview-fallback");
    expect(screen.getByText("프로 브러시 · 정보 불러오는 중")).toBeTruthy();
    expect(screen.queryByText(/사용자 · 원형 촉/u)).toBeNull();

    await act(() => vi.dynamicImportSettled());
    expect(await screen.findByText("질감 · 소프트 입자 촉")).toBeTruthy();
    expect(screen.getByText("알파 질감 · 다중 매핑")).toBeTruthy();
    expect(summary?.getAttribute("data-studio-brush-metadata-state")).toBe("loaded");
    expect(summary?.getAttribute("aria-busy")).toBeNull();
    expect(summary?.getAttribute("data-studio-brush-runtime-id")).toBe("ink-particle");
    expect(summary?.getAttribute("data-studio-brush-runtime-engine")).toBe("dynamic-dabs");
    expect(summary?.getAttribute("data-studio-brush-runtime-tip")).toBe("soft-particle");
    expect(summary?.getAttribute("data-studio-brush-runtime-texture")).toBe("custom-alpha-capable");
    expect(summary?.getAttribute("data-studio-brush-runtime-dynamics")).toBe("mapped-dabs");
    expect(summary?.getAttribute("data-studio-brush-semantic-source")).toBe("runtime-contract");
  });

  it("resolves deferred V6 preset name and media/tip metadata instead of falling back to user round tip", async () => {
    render(
      <StudioActiveBrushSummary
        {...commonProps}
        brushId="v6:rebelle-capillary-wash"
        brushName="v6:rebelle-capillary-wash"
      />
    );

    const summary = document.querySelector("[data-studio-active-brush-summary]");
    expect(summary?.getAttribute("data-studio-brush-metadata-state")).toBe("loading");
    expect(screen.queryByText(/사용자 · 원형 촉/u)).toBeNull();

    await act(() => vi.dynamicImportSettled());
    expect(await screen.findByText(/모세관 꽃양배추 수채 워시/u)).toBeTruthy();
    expect(summary?.getAttribute("data-studio-brush-metadata-state")).toBe("loaded");
    expect(summary?.textContent).toContain("수채·수묵");
  });
});
