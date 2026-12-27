// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CharacterShaperPaintHud } from "./CharacterSculptPaintHud";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

afterEach(cleanup);

function makeHost(overrides: Record<string, unknown> = {}): StudioVrmPoserHost {
  return poserTestHost({
    texturePaintSettings: {
      tool: "surface-brush",
      brushKind: "ink",
      color: "#d85f48",
      sizeTexels: 48,
      opacity: 1,
      blend: "normal",
      fillScope: "contiguous",
      fillTolerance: 24,
      tuning: { flow: 1, hardness: 0.8, minSize: 0.2 },
    },
    texturePaintDisabledReason: "",
    texturePaintStatus: "상의 텍스처를 칠하는 중",
    texturePaintEyedropperActive: false,
    texturePaintStrokeActive: false,
    texturePaintSnapshot: { history: { undoCount: 2, redoCount: 1 }, targets: [], activeTargetId: "tops" },
    handleTexturePaintSettingsChange: vi.fn(),
    setTexturePaintEyedropperActive: vi.fn(),
    handleTexturePaintUndo: vi.fn(),
    handleTexturePaintRedo: vi.fn(),
    handleTexturePaintReset: vi.fn(),
    ...overrides,
  });
}

function renderHud(overrides: Record<string, unknown> = {}) {
  const h = makeHost(overrides);
  const onExit = vi.fn();
  const view = render(<CharacterShaperPaintHud h={h} onExit={onExit} />);
  return { ...view, h, onExit };
}

describe("CharacterShaperPaintHud", () => {
  it("작은 작업면은 실행 취소와 종료를 유지하고 브러시 설정을 선택해서 펼친다", () => {
    const h = makeHost({ viewportCameraInteractionLocked: true });
    const onExit = vi.fn();
    render(<CharacterShaperPaintHud h={h} onExit={onExit} compact />);
    const settings = screen.getByRole("button", { name: "브러시 설정" });
    expect(settings.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("slider", { name: "브러시 굵기" })).toBeNull();
    expect(screen.getByRole("status", { name: "표면 드로잉 상태" }).textContent).toContain("회전 잠금");
    expect(screen.getByRole("status", { name: "표면 드로잉 상태" }).textContent).toContain("상의 텍스처를 칠하는 중");
    fireEvent.click(screen.getByRole("button", { name: "드로잉 되돌리기" }));
    expect(h.handleTexturePaintUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(settings);
    expect(settings.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(settings.getAttribute("aria-controls") ?? "")?.contains(screen.getByRole("slider", { name: "브러시 굵기" }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    expect(h.handleTexturePaintSettingsChange).toHaveBeenCalledWith({ tool: "surface-brush", blend: "erase" });
    fireEvent.click(settings);
    expect(screen.queryByRole("button", { name: "지우개" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉 끝내기" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("그리는 중에는 기록 조작을 잠그고 종료 경로를 남긴다", () => {
    const { h, onExit } = renderHud({ texturePaintStrokeActive: true });
    fireEvent.click(screen.getByRole("button", { name: "드로잉 되돌리기" }));
    fireEvent.click(screen.getByRole("button", { name: "드로잉 다시 실행" }));
    expect(h.handleTexturePaintUndo).not.toHaveBeenCalled();
    expect(h.handleTexturePaintRedo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉 끝내기" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("maps the four tools onto the runtime settings", () => {
    const { h } = renderHud();

    expect(screen.getByRole("button", { name: "브러시" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    expect(h.handleTexturePaintSettingsChange).toHaveBeenCalledWith({ tool: "surface-brush", blend: "erase" });

    fireEvent.click(screen.getByRole("button", { name: "채우기" }));
    expect(h.handleTexturePaintSettingsChange).toHaveBeenLastCalledWith({ tool: "fill" });

    fireEvent.click(screen.getByRole("button", { name: "스포이드" }));
    expect(h.setTexturePaintEyedropperActive).toHaveBeenCalledTimes(1);
  });

  it("marks the eraser and the eyedropper as the active tool from host state", () => {
    const { unmount } = renderHud({
      texturePaintSettings: { ...makeHost().texturePaintSettings, blend: "erase" },
    });
    expect(screen.getByRole("button", { name: "지우개" }).getAttribute("aria-pressed")).toBe("true");
    unmount();

    renderHud({ texturePaintEyedropperActive: true });
    expect(screen.getByRole("button", { name: "스포이드" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("edits size, opacity and color through the runtime", () => {
    const { h } = renderHud();

    fireEvent.change(screen.getByRole("slider", { name: "브러시 굵기" }), { target: { value: "72" } });
    expect(h.handleTexturePaintSettingsChange).toHaveBeenCalledWith({ sizeTexels: 72 });

    fireEvent.change(screen.getByRole("slider", { name: "브러시 농도" }), { target: { value: "0.5" } });
    expect(h.handleTexturePaintSettingsChange).toHaveBeenLastCalledWith({ opacity: 0.5 });

    fireEvent.change(screen.getByLabelText("칠할 색"), { target: { value: "#123456" } });
    expect(h.handleTexturePaintSettingsChange).toHaveBeenLastCalledWith({ color: "#123456" });

    const pressureSelect = screen.getByTestId("shaper-paint-pressure-mode") as HTMLSelectElement;
    expect(pressureSelect.value).toBe("fake");
    fireEvent.change(pressureSelect, { target: { value: "real" } });
    expect(pressureSelect.value).toBe("real");

    const lineColorSelect = screen.getByTestId("shaper-paint-line-color-mode") as HTMLSelectElement;
    expect(lineColorSelect.value).toBe("baseLineColor");
    fireEvent.change(lineColorSelect, { target: { value: "baseHairColor" } });
    expect(lineColorSelect.value).toBe("baseHairColor");
  });

  it("resizes the brush with the [ and ] keys", () => {
    const { h } = renderHud();

    fireEvent.keyDown(document.body, { key: "]" });
    expect(h.handleTexturePaintSettingsChange).toHaveBeenLastCalledWith({ sizeTexels: 56 });

    fireEvent.keyDown(document.body, { key: "[" });
    expect(h.handleTexturePaintSettingsChange).toHaveBeenLastCalledWith({ sizeTexels: 40 });
  });

  it("undoes and redoes paint strokes, and disables what the history cannot do", () => {
    const { h, unmount } = renderHud();

    fireEvent.click(screen.getByRole("button", { name: "드로잉 되돌리기" }));
    expect(h.handleTexturePaintUndo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "드로잉 다시 실행" }));
    expect(h.handleTexturePaintRedo).toHaveBeenCalledTimes(1);
    unmount();

    renderHud({ texturePaintSnapshot: { history: { undoCount: 0, redoCount: 0 }, targets: [], activeTargetId: null } });
    expect((screen.getByRole("button", { name: "드로잉 되돌리기" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "드로잉 다시 실행" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks once more before clearing the surface", () => {
    const { h } = renderHud();

    fireEvent.click(screen.getByRole("button", { name: "이 표면의 드로잉 전부 지우기" }));
    expect(h.handleTexturePaintReset).not.toHaveBeenCalled();
    expect(screen.getByRole("status", { name: "표면 드로잉 상태" }).textContent).toContain("한 번 더 누르면");

    fireEvent.click(screen.getByRole("button", { name: "이 표면의 드로잉 전부 지우기 확인" }));
    expect(h.handleTexturePaintReset).toHaveBeenCalledTimes(1);
  });

  it("exits back to the workshop", () => {
    const { onExit } = renderHud();
    fireEvent.click(screen.getByRole("button", { name: "표면 드로잉 끝내기" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("shows the runtime's reason and locks the tools when painting is unavailable", () => {
    const { h } = renderHud({ texturePaintDisabledReason: "이 모델에는 칠할 수 있는 표면이 없습니다." });

    expect(screen.getByRole("status", { name: "표면 드로잉 상태" }).textContent).toContain("이 모델에는 칠할 수 있는 표면이 없습니다.");
    expect((screen.getByRole("button", { name: "브러시" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "브러시 굵기" }) as HTMLInputElement).disabled).toBe(true);

    fireEvent.keyDown(document.body, { key: "]" });
    expect(h.handleTexturePaintSettingsChange).not.toHaveBeenCalled();
  });

  it("keeps the status line honest while a stroke is still open", () => {
    renderHud({ texturePaintStrokeActive: true });
    expect((screen.getByRole("button", { name: "채우기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status", { name: "표면 드로잉 상태" }).textContent).toContain("상의 텍스처를 칠하는 중");
  });

  it("enables ZIP export strictly according to hasExportablePaintSurface()", () => {
    const baseRuntime = {
      setChannel: vi.fn(() => ({ ok: true })),
      setMaterialMode: vi.fn(),
      setMaterialIntensity: vi.fn(),
      hasExportablePaintSurface: vi.fn(() => false),
    };
    const { rerender } = render(
      <CharacterShaperPaintHud
        h={makeHost({
          texturePaintSnapshot: { history: { undoCount: 0, redoCount: 0 }, targets: [{ id: "tops", label: "상의" }], activeTargetId: "tops" },
          texturePaintRuntime: baseRuntime,
        })}
        onExit={vi.fn()}
      />,
    );
    expect((screen.getByRole("button", { name: /ZIP/i }) as HTMLButtonElement).disabled).toBe(true);

    rerender(
      <CharacterShaperPaintHud
        h={makeHost({
          texturePaintSnapshot: { history: { undoCount: 1, redoCount: 0 }, targets: [], activeTargetId: null },
          texturePaintRuntime: { ...baseRuntime, hasExportablePaintSurface: vi.fn(() => true) },
        })}
        onExit={vi.fn()}
      />,
    );
    expect((screen.getByRole("button", { name: /ZIP/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});
