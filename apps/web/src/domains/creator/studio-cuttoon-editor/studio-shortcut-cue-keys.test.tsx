// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingQuickErgonomicsBar, type StudioDrawingErgonomicsSession } from "./StudioDrawingQuickErgonomicsBar";
import { StudioVisualShortcutHud } from "./StudioVisualShortcutHud";

import { useI18n } from "@/shared/lib/i18n";

/** 단추를 누른 뒤 화면에 잠깐 뜨는 안내의 키. 키가 없으면 null. */
async function cueKey(label: string): Promise<string | null> {
  const hud = await waitFor(() => {
    const node = document.querySelector('[data-studio-shortcut-hud="true"]');
    expect(node?.textContent).toContain(label);
    return node!;
  });
  return hud.querySelector("kbd")?.textContent ?? null;
}

function renderBar(shortcuts: Record<string, string> = {}): void {
  const session = {
    tool: "draw", drawMode: "pen", strokeWidth: 8, stabilizer: 0, effScale: 1.5, symmetryType: "none", canvasFlipH: false,
    zoomLocked: false, viewTransformSuppressed: false, showWebtoonGuides: false, appSettings: { shortcuts },
    setStrokeWidth: vi.fn(), setStabilizer: vi.fn(), setZoom: vi.fn(), setShowWebtoonGuides: vi.fn(), setCanvasOnlyMode: vi.fn(),
    studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
    studioOptionsBarsHandlers: { toggleCanvasFlip: vi.fn() }, studioToolBeltContentHandlers: { setActualPixelView: vi.fn() },
  } as unknown as StudioDrawingErgonomicsSession;
  render(<StudioDrawingQuickErgonomicsBar session={session} />);
}
const openOptions = () => fireEvent.click(screen.getByRole("button", { name: /^옵션 · /u }));

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("단추를 누르면 뜨는 안내의 키", () => {
  it.each(["필기음", "펜촉 효과", "실물 질감", "엔진 상태"])("키가 없는 «%s»은 다른 도구의 키를 보여 주지 않는다", async (name) => {
    renderBar();
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`, "u") }));
    expect(await cueKey(name)).toBeNull();
  });

  it("키가 있는 일은 작가가 정한 키를 보여 준다", async () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: /캔버스 배율 150%/u }));
    expect(await cueKey("배율 맞춤")).toBe("Ctrl/⌘+1");
    cleanup();

    renderBar({ "actual-size-view": "Shift+9" });
    fireEvent.click(screen.getByRole("button", { name: /캔버스 배율 150%/u }));
    expect(await cueKey("배율 맞춤")).toBe("Shift+9");
  });

  it("«캔버스만 보기»의 설명과 안내가 같은 키를 말한다", async () => {
    renderBar({ "toggle-chrome": "Alt+Z" });
    const chip = screen.getByRole("button", { name: /캔버스만 보기/u });
    expect(chip.getAttribute("data-tooltip-shortcut")).toBe("Alt+Z");
    fireEvent.click(chip);
    expect(await cueKey("캔버스만 보기")).toBe("Alt+Z");
  });

  it("키가 비어 있으면 빈 키 모양을 그리지 않는다", () => {
    render(<StudioVisualShortcutHud cue={{ id: 1, keycap: "", label: "필기음", value: "무음" }} />);
    expect(document.querySelector("kbd")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("필기음무음");
  });
});
