// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildStudioInspectorAsideRestHandlers } from "../cuttoon-edit/studio-host-surface-handlers";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { StudioInspectorAsideBody } from "../StudioInspectorAsideBody";
import { StudioStrokeToBalloonCard } from "./StudioStrokeToBalloonCard";

import type { ComponentProps, ReactNode } from "react";
import type { StudioStrokeBalloon } from "./studio-stroke-balloon-swap";
import type { DrawEl, El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

// 여기서 보는 것은 속성 패널이 언제 이 단추를 내는지다. 다른 구역은 제 시험이 따로 있다.
const { asideModel } = vi.hoisted(() => ({ asideModel: { current: null as unknown } }));
vi.mock("../useStudioInspectorAsideModel", () => ({ useStudioInspectorAsideModel: () => asideModel.current }));
vi.mock("../StudioInspectorAsideShell", () => ({ StudioInspectorAsideShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../StudioInspectorContextRouteSync", () => ({ StudioInspectorContextRouteSync: () => null }));
vi.mock("../StudioInspectorSelectionSection", () => ({ StudioInspectorSelectionSection: () => <p>선택한 요소</p> }));
vi.mock("../StudioInspectorMultiSelectionSection", () => ({ StudioInspectorMultiSelectionSection: () => null }));
vi.mock("../StudioInspectorDrawingSection", () => ({ StudioInspectorDrawingSection: () => null }));
vi.mock("../StudioInspectorEmptyCoachSection", () => ({ StudioInspectorEmptyCoachSection: () => null }));
vi.mock("../StudioInspectorUnselectedImageTools", () => ({ StudioInspectorUnselectedImageTools: () => null }));
vi.mock("../ai/drawing-layer/StudioAiDrawingLayerLauncher", () => ({ StudioAiDrawingLayerLauncher: () => null }));

const NAME = "말풍선으로 바꾸기";

/** 끝이 시작점을 살짝 지나친 손그림 고리. `share`가 1보다 작으면 열린다. */
function loop(share = 1.02, size = 1): number[] {
  return Array.from({ length: 80 }, (_, index) => {
    const angle = (index / 79) * share * Math.PI * 2;
    return [300 + size * 120 * Math.cos(angle) + Math.sin(index * 1.7), 260 + size * 80 * Math.sin(angle) + Math.cos(index * 2.3)];
  }).flat();
}

const stroke = (extra: Partial<DrawEl> = {}): DrawEl =>
  ({ id: "line", type: "draw", kind: "freehand", mode: "pen", points: loop(), stroke: "#223344", strokeWidth: 4, ...extra });
const caption = { id: "caption", type: "text", text: "글", x: 0, y: 0, width: 200, fontSize: 24, fill: "#111111", rotation: 0 } as El;

function openCard(source: DrawEl, props: Partial<ComponentProps<typeof StudioStrokeToBalloonCard>> = {}) {
  const onReplace = vi.fn<(source: DrawEl, balloon: StudioStrokeBalloon) => boolean>(() => true);
  const view = render(<StudioStrokeToBalloonCard stroke={source} disabled={false} onReplace={onReplace} {...props} />);
  return { onReplace, ...view };
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("닫힌 획의 «말풍선으로 바꾸기»", () => {
  it("닫힌 획이면 단추를 내고, 누르면 획과 바꿔 끼울 말풍선을 한 번 넘긴다", async () => {
    const source = stroke();
    const { onReplace } = openCard(source);
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    const [from, balloon] = onReplace.mock.calls[0]!;
    expect(from).toBe(source);
    expect(balloon).toMatchObject({ type: "bubble", stroke: "#223344", strokeWidth: 4 });
    expect(balloon.customShapePoints!.length).toBeGreaterThan(40);
    expect(() => studioElementToCrdtSceneElement("page", balloon)).not.toThrow();
  });

  it.each([
    ["처음과 끝이 이어진 선", { points: loop(0.7) }],
    ["안쪽이 좁아", { points: loop(1.02, 0.12) }],
    ["대칭으로 그린 선", { symmetry: { type: "vertical", centerX: 300, centerY: 260 } }],
  ] as const)("바꿀 수 없으면 단추 대신 까닭을 말한다: %s", (reason, extra) => {
    openCard(stroke(extra as Partial<DrawEl>));
    expect(screen.queryByRole("button", { name: NAME })).toBeNull();
    expect(screen.getByText(new RegExp(reason, "u"))).toBeTruthy();
  });

  it("지우개와 직선에서는 아무것도 내지 않는다", () => {
    expect(openCard(stroke({ mode: "eraser" })).container.childElementCount).toBe(0);
    expect(openCard(stroke({ kind: "line", points: [0, 0, 200, 90] })).container.childElementCount).toBe(0);
  });

  it("그사이 원고가 바뀌어 넣지 못하면 알린다", async () => {
    openCard(stroke(), { onReplace: () => false });
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("바꾸지 않았어요"));
  });

  it("계산하는 사이 다른 획을 고르면 옛 획을 바꾸지 않는다", async () => {
    const { onReplace, rerender } = openCard(stroke());
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    rerender(<StudioStrokeToBalloonCard stroke={stroke({ id: "other" })} disabled={false} onReplace={onReplace} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: NAME }).disabled).toBe(false));
    expect(onReplace).not.toHaveBeenCalled();
  });

  it("위에 남는 지우개가 대사를 지우게 되면 누르기 전에 알리고, 그렇지 않으면 말하지 않는다", () => {
    const source = stroke();
    const eraser = stroke({ id: "eraser", mode: "eraser", points: [260, 250, 340, 270], strokeWidth: 20 });
    const hand = stroke({ id: "hand", points: [280, 240, 320, 280] });
    openCard(source, { elements: [source, hand, eraser] });
    expect(screen.getByText(/그 자리의 대사도 지워져 보여요/u)).toBeTruthy();
    cleanup();
    // 지우개 위로 올라갈 수 있으면 대사가 지워지지 않는다.
    openCard(source, { elements: [source, eraser] });
    expect(screen.queryByText(/지워져 보여요/u)).toBeNull();
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const eraser = stroke({ id: "eraser", mode: "eraser", groupId: "other" });
    for (const extra of [{}, { gradient: {} }, { points: loop(0.7) }, { points: loop(1.02, 0.12) }, { symmetry: { type: "vertical", centerX: 0, centerY: 0 } }]) {
      const source = stroke(extra as Partial<DrawEl>);
      const { container } = openCard(source, { elements: [source, eraser] });
      expect(container.textContent!.length).toBeGreaterThan(20);
      expect(container.innerHTML).not.toMatch(/[가-힣]/u);
      cleanup();
    }
  });
});

describe("속성 패널에서의 자리", () => {
  const openBody = (selected: El, overrides: object = {}) => {
    asideModel.current = {
      inspectorContentMode: "selection", inspectorLayout: { primary: "properties" }, inspectorTransientOwners: [], rightResize: { width: 320 },
      inspectorInteractionPolicy: { selection: { disabled: false, reason: "" } }, localHiddenElementIds: new Set<string>(), marqueeIds: [], groups: [],
      elements: [selected, caption], selected, canvasW: 720, canvasH: 1200, masterEditMode: false, replaceStrokeWithBalloon: vi.fn(() => true), ...overrides,
    };
    render(<StudioInspectorAsideBody {...({} as ComponentProps<typeof StudioInspectorAsideBody>)} />);
    return screen.queryByRole<HTMLButtonElement>("button", { name: NAME });
  };

  it("원고의 다른 획을 보고 지워질 자리를 알린다", () => {
    const source = stroke();
    openBody(source, { elements: [source, stroke({ id: "eraser", mode: "eraser", groupId: "tone" })], groups: [{ id: "tone", name: "톤" }] });
    expect(screen.getByText(/그 자리의 대사도 지워져 보여요/u)).toBeTruthy();
  });

  it("닫힌 획 하나를 고르면 «선택한 요소» 바로 위에 나온다", () => {
    const button = openBody(stroke())!;
    expect(button.compareDocumentPosition(screen.getByText("선택한 요소")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("여럿을 고르거나 되돌리기가 없는 마스터 편집이거나 글을 고르면 나오지 않고, 잠겨 있으면 누를 수 없다", () => {
    expect(openBody(stroke(), { marqueeIds: ["line", "caption"] })).toBeNull();
    cleanup();
    expect(openBody(stroke(), { masterEditMode: true })).toBeNull();
    cleanup();
    expect(openBody(caption)).toBeNull();
    cleanup();
    expect(openBody(stroke(), { inspectorInteractionPolicy: { selection: { disabled: true, reason: "잠김" } } })!.disabled).toBe(true);
  });
});

describe("원고에 넣기", () => {
  function hostHandlers(elements: El[], overrides: Partial<Parameters<typeof buildStudioInspectorAsideRestHandlers>[0]> = {}) {
    const commit = vi.fn<(next: El[]) => boolean>(() => true);
    const setSelectedId = vi.fn();
    const handlers = buildStudioInspectorAsideRestHandlers({
      activePageId: "page", masterEditModeRef: { current: false }, collaborationDocumentLocked: false, activeSurfaceReviewLocked: false,
      elements, groups: [], commit, setSelectedId, announceDrawingShortcut: vi.fn(), setTimelinePlaying: vi.fn(), forwarded: {} as never, ...overrides,
    });
    return { commit, setSelectedId, handlers };
  }

  async function balloonFor(source: DrawEl): Promise<StudioStrokeBalloon> {
    const { onReplace } = openCard(source);
    fireEvent.click(screen.getByRole("button", { name: NAME }));
    await waitFor(() => expect(onReplace).toHaveBeenCalled());
    return onReplace.mock.calls[0]![1];
  }

  it("커밋 한 번으로 바꿔 끼우고 새 말풍선을 고른다", async () => {
    const source = stroke();
    const balloon = await balloonFor(source);
    const { commit, setSelectedId, handlers } = hostHandlers([source, caption]);
    expect(handlers.replaceStrokeWithBalloon(source, balloon)).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]![0].map(({ id }) => id)).toEqual([balloon.id, "caption"]);
    expect(setSelectedId).toHaveBeenCalledWith(balloon.id);
  });

  it("공동 편집이 잠겼거나 마스터 편집 중이거나 저장이 거절되면 아무것도 바꾸지 않는다", async () => {
    const source = stroke();
    const balloon = await balloonFor(source);
    for (const overrides of [
      { collaborationDocumentLocked: true }, { activeSurfaceReviewLocked: true }, { masterEditModeRef: { current: true } }, { commit: () => false },
    ]) {
      const { commit, setSelectedId, handlers } = hostHandlers([source], overrides);
      expect(handlers.replaceStrokeWithBalloon(source, balloon)).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      expect(setSelectedId).not.toHaveBeenCalled();
    }
  });
});
