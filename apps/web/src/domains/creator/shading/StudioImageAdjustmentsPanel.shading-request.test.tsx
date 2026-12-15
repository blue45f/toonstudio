// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioImageAdjustmentsPanel } from "../workspace/StudioImageAdjustmentsPanel";

import { getStudioShadingAssistRequestSnapshot, requestStudioShadingAssistOpen, takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";

import type { ImageEl } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const IMAGE: ImageEl = { id: "art", type: "image", src: "data:image/png;base64,ART", x: 0, y: 0, width: 100, height: 100, rotation: 0 };

function renderPanel(onCommitShading = vi.fn(() => ({ ok: true, kind: "layers" }) as const)) {
  return render(
    <StudioImageAdjustmentsPanel
      selected={IMAGE}
      filterClipboard={null}
      onSetFilterClipboard={vi.fn()}
      onPatch={vi.fn()}
      onCommitShading={onCommitShading}
      effectFavoriteState={{ version: 1, favorites: [], recent: [] }}
      onToggleEffectFavorite={vi.fn()}
      onRememberEffectRecent={vi.fn()}
    />,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  takeStudioShadingAssistRequest();
});

describe("보정 패널의 자동 명암 열기 요청", () => {
  it("대기 요청이 오면 접힌 자동 명암 섹션을 펼치고, 섹션 패널이 요청을 꺼내 AI 입체를 고른다", async () => {
    renderPanel();
    const section = screen.getByRole("button", { name: "자동 명암" });
    expect(section.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      requestStudioShadingAssistOpen("depth");
    });
    expect(section.getAttribute("aria-expanded")).toBe("true");
    // 실제 지연 청크가 준비될 때까지 기다린 뒤 선택 상태와 요청 소비를 별도로 확인한다.
    const depthMode = await screen.findByRole("button", { name: "AI 입체" }, { timeout: 20_000 });
    await waitFor(() => expect(depthMode.getAttribute("aria-pressed")).toBe("true"));
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    // 자동 실행은 하지 않는다: 형태 읽기 단추가 기다린다.
    expect(screen.getByRole("button", { name: "형태 읽기" })).toBeTruthy();
  }, 30_000);

  it("기존 AI 입체 패널이 열려 있어도 노멀맵 요청은 새 조명 섹션에서만 소비한다", async () => {
    renderPanel();
    act(() => { requestStudioShadingAssistOpen("depth"); });
    await waitFor(() => expect(getStudioShadingAssistRequestSnapshot()).toBeNull(), { timeout: 10_000 });
    act(() => { requestStudioShadingAssistOpen("normal-map"); });
    expect(screen.getByRole("button", { name: "노멀맵 · 다중 광원" }).getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "노멀맵 · 다중 광원" })), { timeout: 10_000 });
    expect(getStudioShadingAssistRequestSnapshot()).toBeNull();
    expect(screen.getByLabelText("RGB 노멀맵 불러오기")).toBeTruthy();
  }, 20_000);

  it("이미 대기 요청이 있으면 처음부터 펼친 채로 그린다", async () => {
    requestStudioShadingAssistOpen("depth");
    renderPanel();
    expect(screen.getByRole("button", { name: "자동 명암" }).getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(getStudioShadingAssistRequestSnapshot()).toBeNull(), { timeout: 10_000 });
  }, 20_000);

  it("커밋 경로를 넘기지 않으면 자동 명암 섹션을 그리지 않는다", () => {
    render(
      <StudioImageAdjustmentsPanel
        selected={IMAGE}
        filterClipboard={null}
        onSetFilterClipboard={vi.fn()}
        onPatch={vi.fn()}
        effectFavoriteState={{ version: 1, favorites: [], recent: [] }}
        onToggleEffectFavorite={vi.fn()}
        onRememberEffectRecent={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "자동 명암" })).toBeNull();
  });
});
