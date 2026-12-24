// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorBubbleShapeControls } from "../inspector/StudioInspectorBubbleShapeControls";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { applyBubbleAnchors } from "../project/page-shell-runtime";
import { computeCustomShapePointsForBubble } from "./studio-bubble-custom-shape";
import { bubbleSilhouetteLocalPolygon } from "./studio-bubble-merge";

import type { BubbleEl, El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const SPLINE = "스플라인 곡선 윤곽";
const JOINTED = "다관절 대사 꼬리";
const LIGHTNING = "전파·번개 꼬리";
const THOUGHT = "생각 말풍선으로 바꾸기";
const SHAPE_TOOLS = [SPLINE, JOINTED, LIGHTNING] as const;

/** 작가가 손으로 다듬은 여섯 점 윤곽. */
const EDITED = [0, 0, 90, -40, 180, 0, 200, 60, 180, 120, 0, 120];

function balloon(extra: Partial<BubbleEl> = {}): BubbleEl {
  return {
    id: "balloon", type: "bubble", variant: "speech", text: "대사", x: 40, y: 60, width: 180, height: 120,
    fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "left", ...extra,
  };
}

function openDrawer(selected: BubbleEl, overrides: { readonly editActive?: boolean; readonly mutationLocked?: boolean } = {}) {
  const onPatch = vi.fn<(patch: Partial<BubbleEl>) => void>();
  const onSetEditActive = vi.fn();
  render(
    <StudioInspectorBubbleShapeControls
      active={overrides.editActive ?? false} editActive={overrides.editActive ?? false} mutationLocked={overrides.mutationLocked ?? false}
      onAddPoint={vi.fn()} onDisarmPixelTools={vi.fn()} onPatch={onPatch} onRemovePoint={vi.fn()} onSetEditActive={onSetEditActive}
      pointCount={0} selected={selected} selectedPointIndex={null} webtoonTheme="classic"
    />,
  );
  return { onPatch, onSetEditActive };
}

const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>("button", { name, hidden: true });

/** 단추 하나를 누르고 저장된 말풍선을 돌려준다. 저장 규칙의 검사도 함께 거친다. */
async function press(name: string | RegExp, selected: BubbleEl): Promise<BubbleEl> {
  const { onPatch } = openDrawer(selected);
  fireEvent.click(await button(name));
  await waitFor(() => expect(onPatch).toHaveBeenCalled());
  expect(onPatch).toHaveBeenCalledTimes(1);
  cleanup();
  const next = { ...selected, ...onPatch.mock.calls[0]![0] };
  expect(() => studioElementToCrdtSceneElement("page", next)).not.toThrow();
  return next;
}

const pairs = (points: readonly number[] = []) =>
  Array.from({ length: points.length / 2 }, (_, index) => [points[index * 2]!, points[index * 2 + 1]!] as const);

/** 본체 아래로 튀어나온 덩어리 수. 꼬리가 하나면 1이다. */
function tailsBelow(points: readonly number[] | undefined, height: number): number {
  const outside = pairs(points).map(([, y]) => y > height + 1);
  return outside.filter((value, index) => value && !outside[(index + outside.length - 1) % outside.length]).length;
}

const lowest = (points: readonly number[] | undefined) =>
  pairs(points).reduce((best, point) => (point[1] > best[1] ? point : best));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("곡선 윤곽·꺾인 꼬리 단추", () => {
  it("세 모양 단추는 서로 다른 윤곽을 만든다", async () => {
    const results = [];
    for (const name of SHAPE_TOOLS) results.push((await press(name, balloon())).customShapePoints);
    expect(new Set(results.map((points) => JSON.stringify(points))).size).toBe(3);
  });

  it.each(SHAPE_TOOLS)("«%s»는 고른 말풍선의 크기를 따라간다", async (name) => {
    const small = pairs((await press(name, balloon())).customShapePoints);
    const wide = pairs((await press(name, balloon({ width: 360 }))).customShapePoints);
    const right = (points: typeof small) => Math.max(...points.map(([x]) => x));
    expect(right(small)).toBeCloseTo(180, 0);
    expect(right(wide)).toBeCloseTo(360, 0);
  });

  it.each([JOINTED, LIGHTNING])("«%s»는 지금 꼬리가 있는 자리에서 나온다", async (name) => {
    const below = lowest((await press(name, balloon({ tailXRatio: 0.7 }))).customShapePoints);
    expect(below[1]).toBeGreaterThan(140);
    expect(below[0]).toBeCloseTo(126, 0);

    const side = await press(name, balloon({ tailDirection: "right", tailXRatio: 0.5 }));
    const farthest = pairs(side.customShapePoints).reduce((best, point) => (point[0] > best[0] ? point : best));
    expect(farthest[0]).toBeGreaterThan(200);
    expect(farthest[1]).toBeCloseTo(60, 0);
    expect(tailsBelow(side.customShapePoints, 120)).toBe(0);
  });

  it.each([JOINTED, LIGHTNING])("«%s»는 작가가 다듬은 본체 점을 지우지 않는다", async (name) => {
    const next = await press(name, balloon({ customShapePoints: EDITED }));
    const kept = pairs(next.customShapePoints);
    for (const [x, y] of pairs(EDITED)) {
      expect(kept.some(([px, py]) => Math.hypot(px - x, py - y) < 0.02), `${x},${y}`).toBe(true);
    }
    expect(tailsBelow(next.customShapePoints, 120)).toBe(1);
  });

  it("«스플라인 곡선 윤곽»은 다듬은 점을 모두 지나는 곡선이 된다", async () => {
    const next = await press(SPLINE, balloon({ customShapePoints: EDITED }));
    const curve = pairs(next.customShapePoints);
    for (const [x, y] of pairs(EDITED)) {
      expect(curve.some(([px, py]) => Math.hypot(px - x, py - y) < 0.02), `${x},${y}`).toBe(true);
    }
    expect(curve.length).toBeGreaterThan(EDITED.length);
  });

  it("다듬은 윤곽에 있던 꼬리는 새 꼬리로 바뀌고 작가가 옮긴 끝점을 가리킨다", async () => {
    const converted = computeCustomShapePointsForBubble({ width: 180, height: 120, theme: "classic", tail: "left" });
    const tip = pairs(converted).findIndex((point) => point === lowest(converted) || point[1] > 149);
    const moved = [...converted];
    moved[tip * 2] = 30;
    moved[tip * 2 + 1] = 210;
    const next = await press(JOINTED, balloon({ customShapePoints: moved }));
    expect(tailsBelow(next.customShapePoints, 120)).toBe(1);
    expect(lowest(next.customShapePoints)).toEqual([30, 210]);
    expect(next.customShapePoints).not.toEqual(moved);
  });

  it("꼬리 단추를 잇달아 눌러도 꼬리가 쌓이지 않는다", async () => {
    const once = await press(JOINTED, balloon());
    const twice = await press(LIGHTNING, once);
    expect(tailsBelow(once.customShapePoints, 120)).toBe(1);
    expect(tailsBelow(twice.customShapePoints, 120)).toBe(1);
    expect(lowest(twice.customShapePoints)).toEqual(lowest(once.customShapePoints));
  });

  it("한 윤곽으로 이어지지 않으면 바꾸지 않고 까닭을 알린다", async () => {
    // 변이 서로 엇갈려 두 덩어리로 갈라진 윤곽이다.
    const { onPatch } = openDrawer(balloon({ customShapePoints: [0, 0, 180, 120, 180, 0, 0, 120] }));
    fireEvent.click(await button(JOINTED));
    await waitFor(() => expect(screen.getByRole("status", { hidden: true }).textContent).toContain("바꾸지 않았어요"));
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("직접 만든 윤곽이 되면 꼬리 조절 칸이 사라진다고 미리 알린다", async () => {
    openDrawer(balloon());
    await button(JOINTED);
    expect(screen.getByText(/꼬리 방향·길이·자동 부착 칸이 사라/u)).toBeTruthy();
    cleanup();
    openDrawer(balloon({ customShapePoints: EDITED }));
    await button(JOINTED);
    expect(screen.queryByText(/꼬리 방향·길이·자동 부착 칸이 사라/u)).toBeNull();
    expect(screen.getByText(/다듬은 윤곽은 그대로/u)).toBeTruthy();
  });

  it("꼬리까지 한 번에 그린 말풍선에는 그 꼬리가 남고 하나가 더 붙는다고 알린다", async () => {
    const drawn = balloon({ tail: "none", customShapePoints: [0, 0, 180, 0, 180, 120, 160, 120, 150, 190, 130, 120, 0, 120] });
    openDrawer(drawn);
    expect((await button(JOINTED)).title).not.toContain("지금 꼬리 자리");
    expect(screen.getByText(/직접 그린 꼬리가 있으면 그대로 남아요/u)).toBeTruthy();
    cleanup();
    const next = await press(JOINTED, drawn);
    expect(tailsBelow(next.customShapePoints, 120)).toBe(2);
    // 이 서랍이 붙인 꼬리는 다음부터 갈아 끼운다.
    openDrawer(next);
    expect((await button(LIGHTNING)).title).toContain("지금 꼬리 자리");
    expect(screen.queryByText(/직접 그린 꼬리/u)).toBeNull();
    cleanup();
    expect(tailsBelow((await press(LIGHTNING, next)).customShapePoints, 120)).toBe(2);
  });

  it("점 편집 중에 누르면 옛 점을 고른 채로 남지 않게 편집을 끝낸다", async () => {
    const { onPatch, onSetEditActive } = openDrawer(balloon({ customShapePoints: EDITED }), { editActive: true });
    fireEvent.click(await button(JOINTED));
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    expect(onSetEditActive).toHaveBeenCalledWith(false);
  });

  it("잠겨 있으면 네 단추를 모두 누를 수 없다", async () => {
    openDrawer(balloon(), { mutationLocked: true });
    for (const name of [...SHAPE_TOOLS, THOUGHT]) expect((await button(name)).disabled).toBe(true);
  });
});

describe("꺾인 꼬리를 붙였다가 되돌리기", () => {
  const hero = { id: "hero", type: "image", src: "data:,", x: 420, y: 300, width: 120, height: 260 } as unknown as El;
  /** 원고에 넣었을 때 보이는 말풍선. 붙여 둔 인물을 꼬리가 따라간다. */
  const onPage = (bubble: BubbleEl): BubbleEl => applyBubbleAnchors([hero, bubble], 720)[1] as BubbleEl;
  const outlineOf = (bubble: BubbleEl) => bubbleSilhouetteLocalPolygon(onPage(bubble), "classic");

  it.each([JOINTED, LIGHTNING])("«%s»를 되돌리면 꺼 둔 꼬리는 꺼진 채이고, 붙여 둔 꼬리는 다시 인물을 따라간다", async (name) => {
    for (const extra of [{ tail: "none" }, { tailAnchorId: "hero" }, { tail: "right", tailAnchorPoint: { x: 40, y: 400 } }, { tail: "none", tailXRatio: 0.2 }] as const) {
      const before = onPage(balloon(extra));
      const reverted = await press("되돌리기", onPage(await press(name, before)));
      expect(outlineOf(reverted), JSON.stringify(extra)).toEqual(outlineOf(before));
      expect(reverted).toMatchObject(extra);
    }
  });

  it("꼬리를 꺼 둔 말풍선에 붙인 꼬리도 다음 단추가 갈아 끼운다. 좌우로 뒤집은 뒤에도 하나다", async () => {
    const once = await press(JOINTED, balloon({ tail: "none" }));
    expect(tailsBelow((await press(LIGHTNING, once)).customShapePoints, 120)).toBe(1);
    const flipped = await press(/좌우 반전/u, once);
    expect(tailsBelow((await press(LIGHTNING, flipped)).customShapePoints, 120)).toBe(1);
  });

  it("인물에 붙인 말풍선도 꼬리를 꺾은 뒤에는 좌우로 뒤집을 수 있고, 인물이 지워지면 대상을 잊는다", async () => {
    const bent = onPage(await press(JOINTED, onPage(balloon({ tailAnchorId: "hero" }))));
    openDrawer(bent);
    expect((await button(/좌우 반전/u)).disabled).toBe(false);
    expect(screen.getByText(/붙여 둔 대상을 따라가지 않아요/u)).toBeTruthy();
    expect((applyBubbleAnchors([bent], 720)[0] as BubbleEl).tailAnchorId).toBeUndefined();
  });
});

describe("생각 방울 꼬리", () => {
  it("윤곽을 만들지 않고 방울 꼬리가 있는 생각 말풍선으로 바꾼다", async () => {
    const next = await press(THOUGHT, balloon({ tail: "none" }));
    expect(next.variant).toBe("thought");
    expect(next.tail).toBe("left");
    expect(next.customShapePoints).toBeUndefined();
    expect((await press(THOUGHT, balloon({ tail: "right" }))).tail).toBe("right");
  });

  it("다듬은 윤곽에는 방울을 붙일 수 없으므로 누를 수 없고 까닭이 보인다", async () => {
    openDrawer(balloon({ customShapePoints: EDITED }));
    expect((await button(THOUGHT)).disabled).toBe(true);
    expect(screen.getByText(/방울은 떨어져 있어서/u)).toBeTruthy();
  });

  it("방울이 있는 생각 말풍선은 곡선 윤곽으로 바꾸지 않고 까닭을 알린다", async () => {
    const { onPatch } = openDrawer(balloon({ variant: "thought" }));
    fireEvent.click(await button(SPLINE));
    await waitFor(() => expect(screen.getByRole("status", { hidden: true }).textContent).toContain("방울"));
    expect(onPatch).not.toHaveBeenCalled();
  });
});

describe("영어 화면", () => {
  it("꼬리를 바꾼다고 하지 않고 한국어처럼 새로 붙인다고 알린다", async () => {
    useI18n.setState({ lang: "en" });
    for (const tail of ["left", "none"] as const) {
      openDrawer(balloon({ tail, customShapePoints: EDITED }));
      const drawer = (await button("Jointed speech tail")).closest("details")!;
      expect(drawer.textContent).toContain("new tail is attached");
      expect(drawer.textContent).not.toMatch(/only the tail is replaced|[가-힣]/u);
      expect(drawer.textContent!.includes("drew a tail yourself")).toBe(tail === "none");
      cleanup();
    }
  });

  it("단추와 안내에 한글이 남지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    openDrawer(balloon({ variant: "whisper", customShapePoints: undefined }));
    const jointed = await button("Jointed speech tail");
    const drawer = jointed.closest("details")!;
    const text = [drawer.textContent, ...[...drawer.querySelectorAll("[title]")].map((node) => node.getAttribute("title"))].join(" ");
    expect(text).not.toMatch(/[가-힣]/u);
    expect(await button("Change to thought balloon")).toBeTruthy();
  });
});
