// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildSerialStudioBubbleTailSvgPath,
  canDeleteSerialStudioCanvasObject,
  cloneSerialStudioCanvasObjectWithOffset,
  computeSerialStudioAlignedObjectPosition,
  computeSerialStudioClipFramePolygon,
  createEmptySerialStudioCanvasHistory,
  filterSerialStudioBubbleOrEffectTemplates,
  SERIAL_STUDIO_BUBBLE_FONTS,
  SERIAL_STUDIO_BUBBLE_TEMPLATES,
  SERIAL_STUDIO_CANVAS_ALIGNMENTS,
  SERIAL_STUDIO_CANVAS_BASE_WIDTH,
  SERIAL_STUDIO_CLIP_FRAMES,
  SERIAL_STUDIO_EFFECT_TEMPLATES,
  SERIAL_STUDIO_MAX_HISTORY_STEPS,
  partitionSerialStudioFontsByFavorite,
  pushSerialStudioCanvasHistorySnapshot,
  redoSerialStudioCanvasHistory,
  toggleSerialStudioFavoriteFont,
  undoSerialStudioCanvasHistory,
} from "../bubble-preset-editor-engine";
import { studioBubbleBody } from "../studio-bubble-body";
import { computeBubbleShapeGeometry, sampleBubblePathDataToPolygon } from "../studio-bubble-custom-shape";
import { makePresetBalloon, presetIllustration } from "../studio-bubble-preset-shape";
import { StudioBubblePresetEditorPanel } from "../StudioBubblePresetEditorPanel";

const fixture = vi.hoisted(() => ({
  ownerId: null as string | null,
  ready: true,
  values: new Map<string, string>(),
  failWrites: false,
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ ready: fixture.ready, data: fixture.ownerId === null ? null : { user: { id: fixture.ownerId } } }),
}));
vi.mock("../../studio-ui-preferences-sqlite", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../studio-ui-preferences-sqlite")>();
  const repository = actual.createStudioUiPreferencesRepository({
    get: async (key) => fixture.values.get(key) ?? null,
    set: async (key, value) => {
      if (fixture.failWrites) throw new Error("quota");
      fixture.values.set(key, value);
    },
    delete: async (key) => { fixture.values.delete(key); },
  });
  return { ...actual, acquireProductStudioUiPreferencesRepository: async () => repository };
});

describe("Ggumtoon BubbleEditor Engine (ggumtoon-bubble-editor-engine)", () => {
  it("builds 66 speech bubble templates ordered [57..66, 1..56] and 3 effect templates", () => {
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES).toHaveLength(66);
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES[0]?.assetNumber).toBe(57);
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES[9]?.assetNumber).toBe(66);
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES[10]?.assetNumber).toBe(1);
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES[65]?.assetNumber).toBe(56);
    expect(SERIAL_STUDIO_BUBBLE_TEMPLATES[0]?.src).toBe("/bubbles/bubble-57.png");

    expect(SERIAL_STUDIO_EFFECT_TEMPLATES).toHaveLength(3);
    expect(SERIAL_STUDIO_EFFECT_TEMPLATES.map((e) => e.src)).toEqual([
      "/effects/effect-1.png",
      "/effects/effect-2.png",
      "/effects/effect-3.png",
    ]);

    expect(filterSerialStudioBubbleOrEffectTemplates("bubble", "66").length).toBeGreaterThanOrEqual(1);
  });

  it("provides 40 Korean webtoon fonts and toggles favorites", () => {
    expect(SERIAL_STUDIO_BUBBLE_FONTS).toHaveLength(40);

    const fav1 = toggleSerialStudioFavoriteFont([], "NanumSquare");
    expect(fav1).toEqual(["NanumSquare"]);

    const partitioned = partitionSerialStudioFontsByFavorite(fav1);
    expect(partitioned.favorites[0]?.family).toBe("NanumSquare");

    const fav2 = toggleSerialStudioFavoriteFont(fav1, "NanumSquare");
    expect(fav2).toEqual([]);
  });

  it("supports 9 clip frames with polygon vertex math and 6-way canvas alignment on 600px canvas", () => {
    expect(SERIAL_STUDIO_CLIP_FRAMES.map((f) => f.id)).toEqual([
      "none",
      "circle",
      "rect",
      "roundRect",
      "hexagon",
      "pentagon",
      "triangle",
      "diamond",
      "star",
    ]);

    const pentagon = computeSerialStudioClipFramePolygon("pentagon");
    expect(pentagon).toHaveLength(5);

    const star = computeSerialStudioClipFramePolygon("star");
    expect(star).toHaveLength(10);

    expect(SERIAL_STUDIO_CANVAS_BASE_WIDTH).toBe(600);
    expect(SERIAL_STUDIO_CANVAS_ALIGNMENTS).toHaveLength(6);

    const baseObj = {
      left: 40,
      top: 30,
      width: 200,
      height: 100,
      scaleX: 1,
      scaleY: 1,
    };
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "left",
        canvasWidth: 600,
        canvasHeight: 900,
      }).left,
    ).toBe(16);
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "center-h",
        canvasWidth: 600,
        canvasHeight: 900,
      }).left,
    ).toBe(200);
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "right",
        canvasWidth: 600,
        canvasHeight: 900,
      }).left,
    ).toBe(384);
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "top",
        canvasWidth: 600,
        canvasHeight: 900,
      }).top,
    ).toBe(16);
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "center-v",
        canvasWidth: 600,
        canvasHeight: 900,
      }).top,
    ).toBe(400);
    expect(
      computeSerialStudioAlignedObjectPosition({
        object: baseObj,
        align: "bottom",
        canvasWidth: 600,
        canvasHeight: 900,
      }).top,
    ).toBe(784);
  });

  it("enforces 60-step Undo/Redo ring buffer, +20px clone offset, scene-bg guard, and SVG tail path", () => {
    expect(SERIAL_STUDIO_MAX_HISTORY_STEPS).toBe(60);

    expect(canDeleteSerialStudioCanvasObject({ dataType: "scene-bg" })).toBe(false);
    expect(canDeleteSerialStudioCanvasObject({ dataType: "bubble" })).toBe(true);

    let history = createEmptySerialStudioCanvasHistory("step-0");
    for (let i = 1; i <= 65; i += 1) {
      history = pushSerialStudioCanvasHistorySnapshot(history, `step-${i}`);
    }
    expect(history.snapshots.length).toBeLessThanOrEqual(SERIAL_STUDIO_MAX_HISTORY_STEPS);
    expect(history.snapshots[history.currentIndex]).toBe("step-65");

    const undone = undoSerialStudioCanvasHistory(history);
    expect(undone.snapshot).toBe("step-64");

    const redone = redoSerialStudioCanvasHistory(undone.state);
    expect(redone.snapshot).toBe("step-65");

    const cloned = cloneSerialStudioCanvasObjectWithOffset(
      {
        id: "elem-1",
        dataType: "bubble",
        left: 100,
        top: 150,
        width: 200,
        height: 100,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        flipX: false,
        flipY: false,
      },
      "elem-2",
    );
    expect(cloned.left).toBe(120);
    expect(cloned.top).toBe(170);

    const svgPath = buildSerialStudioBubbleTailSvgPath({
      x: 10,
      y: 10,
      w: 120,
      h: 60,
      tail: "bottom-left",
    });
    expect(svgPath).toContain("M ");
  });
});

describe("스타일을 고른 말풍선 원고", () => {
  it("11개 윤곽과 6개 선, 효과 3개, 꼬리 3가지가 미리보기 좌표와 일치한다", () => {
    for (const tail of ["bottom-left", "none", "bottom-right"] as const) {
      const combinations = new Set<string>();
      for (const item of [...SERIAL_STUDIO_BUBBLE_TEMPLATES, ...SERIAL_STUDIO_EFFECT_TEMPLATES]) {
        const balloon = makePresetBalloon(item, tail, "Gowun Batang");
        const { path, dash, weight, fill } = presetIllustration(item, tail);
        const outline = sampleBubblePathDataToPolygon(path, 12);
        const { customShapePoints: points, height, width } = balloon;
        expect(width).toBeGreaterThan(40);
        expect(height).toBeGreaterThan(24);
        expect(points.length).toBeGreaterThanOrEqual(8);
        expect(points.length).toBeLessThanOrEqual(480);
        expect(points).toHaveLength(outline.length);
        const offset = [points[0]! - 2 * outline[0]!, points[1]! - 2 * outline[1]!];
        const residual = points.map((v, index) => Math.abs(v - 2 * outline[index]! - offset[index % 2]!));
        expect(Math.max(...residual)).toBeLessThan(0.021);
        expect(balloon).toMatchObject({
          tail: tail === "none" ? "none" : tail === "bottom-left" ? "left" : "right",
          font: "Gowun Batang", text: "", fill, strokeStyle: { dash }, strokeWidth: weight * 2,
        });
        const { tailSpec } = computeBubbleShapeGeometry({ ...balloon, theme: "classic" });
        if (tail === "none") expect(tailSpec).toBeNull();
        else if (tail === "bottom-right") expect(tailSpec?.ratio).toBeGreaterThan(0.5);
        else expect(tailSpec?.ratio).toBeLessThan(0.5);
        const [part] = studioBubbleBody({ ...balloon, id: "test" }, "classic");
        expect(part).toMatchObject({ shape: "polygon", points, fill, strokeWidth: weight * 2 });
        if (dash === "solid") expect(part?.dash).toBeUndefined();
        else expect(part?.dash?.length).toBeGreaterThan(0);
        if (item.category === "bubble") combinations.add(JSON.stringify(part));
      }
      expect(combinations.size).toBe(66);
    }
  });
});

describe("StudioBubblePresetEditorPanel", () => {
  const initialLang = useI18n.getState().lang;
  beforeEach(() => {
    fixture.ownerId = null;
    fixture.ready = true;
    fixture.failWrites = false;
    fixture.values.clear();
    useI18n.setState({ lang: "ko" });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.removeItem("dreamtoon_fav_fonts");
    useI18n.setState({ lang: initialLang });
  });

  it("윤곽과 선으로 66개를 조합하고 대사 쓰기로만 고른 모양을 넣는다", () => {
    const onInsertBubble = vi.fn(() => true);
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} />);

    const panel = screen.getByRole("region", { name: "말풍선 프리셋 미리보기" });
    expect(panel).toBe(screen.getByTestId("ggumtoon-bubble-editor-panel"));
    const choices = within(panel).getAllByRole("radio");
    expect(choices).toHaveLength(11);
    const lines = within(panel).getByRole("group", { name: "선 모양" });
    const available = new Set<string>();
    for (const line of within(lines).getAllByRole("button")) {
      fireEvent.click(line);
      for (const choice of within(panel).getAllByRole("radio")) available.add(choice.getAttribute("aria-label")!);
    }
    expect(available.size).toBe(SERIAL_STUDIO_BUBBLE_TEMPLATES.length);
    fireEvent.click(within(lines).getByRole("button", { name: "가는 선" }));
    expect(panel.querySelector("img")).toBeNull();
    expect(panel.textContent).not.toContain("원본");
    const path = screen.getByTestId("ggumtoon-tail-svg-path").getAttribute("d");
    fireEvent.click(screen.getByTestId("ggumtoon-tpl-bubble-2"));
    expect(screen.getByTestId("ggumtoon-tail-svg-path").getAttribute("d")).not.toBe(path);
    fireEvent.click(screen.getByRole("button", { name: "채움" }));
    expect(screen.getByRole("radio", { name: "말풍선 예시 57" })).toHaveProperty("checked", true);
    const last = screen.getByRole<HTMLInputElement>("radio", { name: "말풍선 예시 66" });
    fireEvent.click(last);
    expect(last.checked).toBe(true);
    expect(screen.getByText("말풍선 예시 66")).toBeDefined();
    expect(onInsertBubble).not.toHaveBeenCalled();

    const insert = screen.getByRole("button", { name: "이 모양으로 대사 쓰기" });
    expect(insert.getAttribute("aria-describedby")).toBe(screen.getByText(/원고에 넣으면 바로 대사/).id);
    fireEvent.click(insert);
    expect(onInsertBubble).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      variant: "speech", customShapePoints: expect.any(Array), text: "", fill: "#111111", textFill: "#ffffff",
    }));
  });

  it("번호를 찾고 지울 때는 삽입하지 않으며, 검색 결과가 없으면 넣기를 막는다", () => {
    const onInsertBubble = vi.fn(() => true);
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} />);
    const search = screen.getByRole<HTMLInputElement>("searchbox", { name: "말풍선 번호 검색" });
    const insert = screen.getByRole<HTMLButtonElement>("button", { name: "이 모양으로 대사 쓰기" });
    fireEvent.change(search, { target: { value: "63" } });
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByText("말풍선 예시 63")).toBeDefined();
    fireEvent.change(search, { target: { value: "99" } });
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.getByText(/일치하는 번호가 없어요/)).toBeDefined();
    expect(insert.disabled).toBe(true);
    fireEvent.click(insert);
    fireEvent.click(screen.getByRole("button", { name: "검색 지우기" }));
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("");
    expect(insert.disabled).toBe(false);
    expect(screen.getByText("말풍선 예시 63")).toBeDefined();
    fireEvent.change(search, { target: { value: "37" } });
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    fireEvent.keyDown(search, { key: "Escape", keyCode: 229 });
    expect(search.value).toBe("37");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search.value).toBe("");
    expect(screen.getAllByRole("radio")).toHaveLength(11);
    expect(screen.getByRole("radio", { name: "말풍선 예시 37" })).toHaveProperty("checked", true);
    expect(screen.getByRole("button", { name: "점선" }).getAttribute("aria-pressed")).toBe("true");
    expect(onInsertBubble).not.toHaveBeenCalled();
  });

  it("방향키로 탭을 바꾸면 검색을 초기화하고 외침 버튼으로만 한 번 넣는다", () => {
    const onInsertBubble = vi.fn(() => true);
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} />);
    const balloons = screen.getByTestId("ggumtoon-asset-tab-bubble");
    const effects = screen.getByTestId("ggumtoon-asset-tab-effect");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "60" } });
    fireEvent.keyDown(balloons, { key: "ArrowRight" });
    expect(document.activeElement).toBe(effects);
    expect(effects.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "효과 번호 검색" }).value).toBe("");
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(screen.getByRole("radio", { name: "효과 예시 3" }));
    expect(screen.getByText("효과 예시 3")).toBeDefined();
    expect(screen.queryByRole("button", { name: "이 모양으로 대사 쓰기" })).toBeNull();
    expect(onInsertBubble).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이 효과로 대사 쓰기" }));
    expect(onInsertBubble).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      variant: "shout", tail: "left", text: "", customShapePoints: expect.any(Array),
    }));
    fireEvent.keyDown(effects, { key: "Home" });
    expect(document.activeElement).toBe(balloons);
    expect(screen.getByText("말풍선 예시 1")).toBeDefined();
  });

  it("글꼴과 즐겨찾기, 프레임, 꼬리, 정렬과 복제 기록을 미리보기 안에서 바꾼다", async () => {
    const onInsertBubble = vi.fn(() => true);
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} />);
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "대사 글꼴" });
    expect(select.options).toHaveLength(1 + SERIAL_STUDIO_BUBBLE_FONTS.length);
    expect(select.value).toBe("Pretendard");
    expect(document.querySelector('link[href*="fonts.googleapis.com"]')).toBeNull();
    fireEvent.change(select, { target: { value: "Gowun Batang" } });
    expect(screen.getByText("잠깐만!").getAttribute("font-family")).toBe("Gowun Batang");
    const toggle = screen.getByTestId("ggumtoon-toggle-fav-font-btn");
    await waitFor(() => expect(toggle).toHaveProperty("disabled", false));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(select.value).toBe("Gowun Batang");
    expect(select.selectedOptions[0]?.parentElement?.getAttribute("label")).toBe("즐겨찾기");

    const path = screen.getByTestId("ggumtoon-tail-svg-path");
    const previousPath = path.getAttribute("d");
    fireEvent.click(screen.getByTestId("ggumtoon-tail-bottom-right"));
    expect(path.getAttribute("d")).not.toBe(previousPath);
    fireEvent.click(screen.getByText(/프레임/, { selector: "summary" }));
    expect(screen.getAllByTestId(/^ggumtoon-clip-frame-/)).toHaveLength(9);
    const star = screen.getByTestId("ggumtoon-clip-frame-star");
    fireEvent.click(star);
    expect(star.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByText("위치와 복제 미리보기"));
    expect(screen.getAllByTestId(/^ggumtoon-align-/)).toHaveLength(6);
    const coords = screen.getByTestId("ggumtoon-active-layer-coords");
    const undo = screen.getByTestId<HTMLButtonElement>("ggumtoon-history-undo");
    const redo = screen.getByTestId<HTMLButtonElement>("ggumtoon-history-redo");
    expect(undo.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("ggumtoon-align-left"));
    expect(coords.textContent).toContain("(16, 430)");
    fireEvent.click(screen.getByTestId("ggumtoon-align-center-h"));
    expect(coords.textContent).toContain("(220, 430)");
    fireEvent.click(screen.getByTestId("ggumtoon-layer-clone"));
    expect(coords.textContent).toContain("(240, 450)");
    fireEvent.click(undo);
    expect(coords.textContent).toContain("(220, 430)");
    expect(redo.disabled).toBe(false);
    fireEvent.click(redo);
    expect(coords.textContent).toContain("(240, 450)");
    expect(select.value).toBe("Gowun Batang");
    expect(redo.disabled).toBe(true);
    expect(onInsertBubble).not.toHaveBeenCalled();
  });

  it("잠긴 원고에서도 두 종류를 미리 볼 수 있고 언어를 바꿔도 선택을 유지한다", () => {
    const onInsertBubble = vi.fn(() => true);
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} insertionDisabled />);
    const insert = screen.getByRole<HTMLButtonElement>("button", { name: "이 모양으로 대사 쓰기" });
    expect(insert.disabled).toBe(true);
    fireEvent.click(insert);
    fireEvent.click(screen.getByTestId("ggumtoon-asset-tab-effect"));
    fireEvent.click(screen.getByTestId("ggumtoon-tpl-effect-2"));
    expect(screen.getByText(/원고가 잠겨/)).toBeDefined();
    act(() => useI18n.setState({ lang: "en" }));
    const panel = screen.getByRole("region", { name: "Balloon preset preview" });
    expect(panel.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByText("Effect sample 2")).toBeDefined();
    expect(screen.getByRole("combobox", { name: "Dialogue font" })).toBeDefined();
    const shout = screen.getByRole<HTMLButtonElement>("button", { name: "Insert effect and type" });
    expect(shout.disabled).toBe(true);
    fireEvent.click(shout);
    expect(onInsertBubble).not.toHaveBeenCalled();
  });

  it("글꼴 별표는 직접 고른 항목만 기억하고, 저장이 막혀도 현재 창에서는 바꿀 수 있다", async () => {
    window.localStorage.setItem("dreamtoon_fav_fonts", JSON.stringify(["ChosunBg"]));
    fixture.values.set("favorite-fonts:guest", "bad data");
    const panel = render(<StudioBubblePresetEditorPanel />);
    expect(screen.queryByRole("group", { name: "즐겨찾기" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "NanumGothic" } });
    expect(screen.getByText("잠깐만!").getAttribute("font-family")).toBe("Nanum Gothic");
    const link = document.querySelector('link[href*="Nanum+Gothic"]');
    if (!link) throw new Error("선택한 글꼴을 불러오지 않았습니다.");
    fireEvent.error(link);
    expect(screen.getByText(/불러오지 못해/)).toBeDefined();
    await waitFor(() => expect(screen.getByRole("button", { name: "즐겨찾기에 추가" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기에 추가" }));
    await waitFor(() => expect(fixture.values.get("favorite-fonts:guest")).toBe(JSON.stringify(["NanumGothic"])));
    expect(window.localStorage.getItem("dreamtoon_fav_fonts")).toBe(JSON.stringify(["ChosunBg"]));
    panel.unmount();
    render(<StudioBubblePresetEditorPanel />);
    expect((await screen.findByRole("group", { name: "즐겨찾기" })).textContent).toBe("나눔고딕");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ChosunBg" } });
    expect(screen.getByText(/설치된 기기/)).toBeDefined();
    fixture.failWrites = true;
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기에 추가" }));
    expect(await screen.findByText(/이 창에서만/)).toBeDefined();
    expect(screen.getByRole("button", { name: "즐겨찾기에서 빼기" })).toHaveProperty("ariaPressed", "true");
  });

  it("계정 전환 전에 다른 소유자의 즐겨찾기를 표시하지 않는다", async () => {
    fixture.ownerId = "one";
    fixture.values.set("favorite-fonts:user:one", JSON.stringify(["NanumGothic"]));
    fixture.values.set("favorite-fonts:user:two", JSON.stringify(["ChosunBg"]));
    const panel = render(<StudioBubblePresetEditorPanel />);
    expect((await screen.findByRole("group", { name: "즐겨찾기" })).textContent).toBe("나눔고딕");
    fixture.ownerId = "two";
    fixture.ready = false;
    panel.rerender(<StudioBubblePresetEditorPanel />);
    expect(screen.queryByRole("group", { name: "즐겨찾기" })).toBeNull();
    fixture.ready = true;
    panel.rerender(<StudioBubblePresetEditorPanel />);
    expect((await screen.findByRole("group", { name: "즐겨찾기" })).textContent).not.toBe("나눔고딕");
    expect(within(screen.getByRole("group", { name: "즐겨찾기" })).getByRole("option").getAttribute("value")).toBe("ChosunBg");
    fixture.ownerId = null;
    panel.rerender(<StudioBubblePresetEditorPanel />);
    expect(screen.queryByRole("group", { name: "즐겨찾기" })).toBeNull();
  });

  it("대사와 글꼴, 꼬리를 그대로 넘기고 원고가 거절한 경우에만 실패를 안내한다", () => {
    const onInsertBubble = vi.fn(() => false);
    const dialogue = "잠깐, 같이 갈래?";
    render(<StudioBubblePresetEditorPanel onInsertBubble={onInsertBubble} dialogue={dialogue} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Gowun Batang" } });
    fireEvent.click(screen.getByTestId("ggumtoon-tail-bottom-right"));
    fireEvent.click(screen.getByRole("button", { name: "선과 점" }));
    const insert = screen.getByRole("button", { name: "대사와 함께 넣기" });
    fireEvent.click(insert);
    expect(onInsertBubble).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      text: dialogue, font: "Gowun Batang", tail: "right", strokeStyle: expect.objectContaining({ dash: "dashDot" }),
    }));
    expect(screen.getByRole("alert").textContent).toContain("넣지 못했어요");
    onInsertBubble.mockReturnValue(true);
    fireEvent.click(insert);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("단독 미리보기에는 원고에 넣는 버튼을 표시하지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioBubblePresetEditorPanel />);
    expect(screen.getByText("Shapes and fonts are for preview only.")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Insert/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filled" }));
    fireEvent.click(screen.getByRole("radio", { name: "Balloon sample 56" }));
    expect(screen.getByText("Balloon sample 56")).toBeDefined();
  });
});
