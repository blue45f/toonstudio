// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { readStudioCuttoonEditorHostSource } from "./read-studio-cuttoon-editor-source";
import { StudioCuttoonEditorContextMenu } from "./StudioCuttoonEditorContextMenu";
import { StudioDrawingAuxGuideChips } from "./StudioDrawingInputHudStrip";

/** 편집기가 실제로 넘기는 이름만 담는다. 없는 이름을 부르면 단추가 아무 일도 하지 않는다. */
function hostSession(overrides: Record<string, unknown> = {}): StudioCuttoonEditorViewSession {
  return {
    contextMenu: { visible: true, x: 10, y: 10, elId: null }, contextMenuEl: null, contextMenuBg3dEditSource: null,
    groups: [], setContextMenu: vi.fn(), canvasFlipH: false, symmetryType: "none", vanishingPoints: [], showWebtoonGuides: false,
    zoomLocked: false, viewTransformSuppressed: false, appSettings: { shortcuts: { "flip-canvas": "Shift+M" } },
    studioOptionsBarsHandlers: { toggleCanvasFlip: vi.fn(), openQuickAccess: vi.fn(), openBrushStudio: vi.fn() },
    studioToolBeltContentHandlers: { setActualPixelView: vi.fn() },
    ...overrides,
  } as unknown as StudioCuttoonEditorViewSession;
}

afterEach(cleanup);

describe("캔버스 좌우 반전과 배율을 여는 자리", () => {
  it("편집기가 두 처리기를 실제로 넘긴다", () => {
    const source = readStudioCuttoonEditorHostSource("host-relative");
    expect(source).toMatch(/\btoggleCanvasFlip: toggleHorizontalCanvasView\b/u);
    expect(source).toMatch(/\bsetActualPixelView\b/u);
  });

  it("캔버스를 오른쪽 단추로 눌러 반전하고 배율을 되돌린다", () => {
    const session = hostSession();
    render(<StudioCuttoonEditorContextMenu {...session} />);
    fireEvent.click(screen.getByRole("menuitem", { name: /캔버스 좌우 반전/u }));
    expect(session.studioOptionsBarsHandlers.toggleCanvasFlip).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("menuitem", { name: /보기 배율/u }));
    expect(session.studioToolBeltContentHandlers.setActualPixelView).toHaveBeenCalledOnce();
  });

  it("배율을 잠갔을 때는 아무 일도 하지 않을 배율 항목을 보이지 않는다", () => {
    render(<StudioCuttoonEditorContextMenu {...hostSession({ zoomLocked: true })} />);
    expect(screen.queryByRole("menuitem", { name: /보기 배율/u })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /캔버스 좌우 반전/u })).toBeTruthy();
  });

  it("옵션의 «좌우 반전»이 화면을 뒤집고, 작가가 바꾼 단축키를 알려 준다", () => {
    const session = hostSession();
    render(<StudioDrawingAuxGuideChips session={session} blocked={false} blockedReasonId="reason" quickShapeEnabled={false} quickMenuSlotCount={6} onToggleQuickShape={vi.fn()} />);
    const chip = screen.getByRole("button", { name: /좌우 반전/u });
    expect(chip.getAttribute("data-tooltip-shortcut")).toBe("Shift+M");
    fireEvent.click(chip);
    expect(session.studioOptionsBarsHandlers.toggleCanvasFlip).toHaveBeenCalledOnce();
  });
});

describe("세션 타입에 적힌 선택 처리기", () => {
  // `이름?: () => void`는 편집기가 넘기지 않아도 타입 검사를 통과한다. 그러면 그것을 부르는 단추가 조용히 죽는다.
  it("모두 편집기가 실제로 넘기는 이름이다", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    const declared = ["./StudioCuttoonEditorViewSession.ts", "./StudioCuttoonEditorViewSessionCore.ts", "./StudioCuttoonEditorViewSessionRest.ts"]
      .flatMap((path) => [...read(path).matchAll(/^\s+(?:readonly )?(\w+)\?: \(/gmu)].map(([, name = ""]) => name));
    const provided = read("../cuttoon-editor/slices/useEditorSurfaceRenderSlice.tsx") + read("../cuttoon-edit/studio-host-editor-view-session-builder.ts");
    expect(declared.length).toBeGreaterThan(3);
    expect(declared.filter((name) => !new RegExp(`\\b${name}\\b`, "u").test(provided))).toEqual([]);
  });
});
