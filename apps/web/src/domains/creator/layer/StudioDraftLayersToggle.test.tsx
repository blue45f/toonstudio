// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { planStudioLayerItemsPatch } from "../cuttoon-edit/studio-host-element-layout-helpers";
import { mergeStudioPendingStrokeElements } from "../workspace/pending-stroke-durability";
import { layerOperationsContext } from "./__fixtures__/layer-operations-context";
import { isStudioDraftElement } from "./studio-draft-layers";
import { createStudioLayerOperations } from "./studio-layer-operations";
import { BUILTIN_STUDIO_LAYER_TEMPLATES } from "./studio-layer-template";
import { layerTemplateInLanguage } from "./studio-layer-template-names";
import { StudioLayerNavigator, type StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import { useSettledStudioLayerOperations } from "./useSettledStudioLayerOperations";
import { canColorStudioLayer, getStudioColoredLayers, isStudioLayerColored, setStudioColoredLayers } from "./studio-layer-view-color";

import type { DrawEl, El } from "../studio-element-model";
import type { LayerGroup } from "./layers";
import type { StudioLayerNavigatorItem } from "./studio-layer-navigator";

import { useI18n } from "@/shared/lib/i18n";

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const DRAFTS: readonly El[] = [
  stroke("rough", { layerRole: "rough" }), stroke("conti", { layerRole: "storyboard" }), stroke("off", { layerRole: "rough", hidden: true }), stroke("ink"),
];

const rows = (elements: readonly El[]): StudioLayerNavigatorItem[] => elements.map((element, zIndex) => ({
  id: element.id, type: element.type, label: element.id, zIndex, groupId: element.groupId, hidden: element.hidden,
  role: element.layerRole, emeresSourceId: element.emeresSourceId, canShowColor: canColorStudioLayer(element),
}));

/** 편집기와 같은 함수로 원고를 고치고, 커밋마다 되돌릴 기록을 하나씩 남긴다. */
function openPanel(elements: readonly El[], { groups = [] as LayerGroup[], pageId = "page" as string | null, readOnly = false, selectedIds = [] as string[] } = {}) {
  const history: El[][] = [[...elements]];
  let show: (next: readonly El[]) => void = () => {};
  function Panel() {
    const [current, setCurrent] = useState<readonly El[]>(() => history.at(-1)!);
    show = setCurrent;
    const apply = (action: StudioLayerNavigatorAction) => {
      if (action.type !== "set-items-hidden") return;
      const next = planStudioLayerItemsPatch(current, action.ids, () => ({ hidden: action.hidden }));
      if (next) { history.push(next); setCurrent(next); }
    };
    return (
      <StudioLayerNavigator items={rows(current)} groups={groups} selectedIds={selectedIds} pageKey="page" livePageId={pageId} readOnly={readOnly}
        localHiddenIds={new Set()} onToggleLocalHidden={vi.fn()} onSelectionChange={vi.fn()} onAction={apply} />
    );
  }
  const view = render(<Panel />);
  return {
    ...view,
    commits: () => history.length - 1,
    blue: () => history.at(-1)!.flatMap((element) => (isStudioLayerColored(getStudioColoredLayers(), element) ? [element.id] : [])),
    hidden: () => history.at(-1)!.flatMap(({ id, hidden }) => (hidden ? [id] : [])),
    /** 레이어 줄의 눈 단추처럼 이 단추 밖에서 원고가 바뀐 일. */
    edit: (change: (elements: readonly El[]) => readonly El[]) => {
      const next = [...change(history.at(-1)!)];
      history.push(next);
      act(() => show(next));
    },
    /** 실행 취소와 다시 실행처럼 기록 속의 원고로 옮겨 간 일. 옮겨 간 원고가 지금 원고가 된다. */
    travel: (step: number) => {
      history.push(history[step]!);
      act(() => show(history[step]!));
    },
  };
}

/** `waiting`은 방금 그어 아직 원고에 들어가지 않은 획이다. 레이어 동작은 편집기와 같은 길을 지난다. */
function openPanelWhileDrawing(elements: readonly El[], waiting: readonly El[]) {
  const pending: { current: { pageId: string; strokes: El[] } | null } = { current: { pageId: "page", strokes: [...waiting] } };
  const groups: LayerGroup[] = [{ id: "draft", name: "스케치" }];
  const history: string[][] = [];
  function Editor() {
    const [current, setCurrent] = useState<readonly El[]>(elements);
    const write = (next: readonly El[] | null) => {
      if (!next) return;
      history.push(next.map(({ id, hidden }) => (hidden ? `${id} 꺼짐` : id)));
      setCurrent(next);
    };
    const { handleLayerNavigatorAction } = useSettledStudioLayerOperations(createStudioLayerOperations(layerOperationsContext({
      elements: [...current], groups, elementById: new Map(current.map((element) => [element.id, element])),
      patchLayerItems: (ids, patch) => write(planStudioLayerItemsPatch(current, ids, patch)),
    })), {
      elements: current, activePageId: "page", pendingStrokeCommitsRef: pending,
      flushPendingStrokeCommitsRef: { current: () => {
        const strokes = pending.current?.strokes ?? [];
        pending.current = null;
        write(mergeStudioPendingStrokeElements(current, strokes));
        return true;
      } },
    });
    return (
      <StudioLayerNavigator items={rows(current)} groups={groups} selectedIds={[]} pageKey="page" livePageId="page" readOnly={false}
        localHiddenIds={new Set()} onToggleLocalHidden={vi.fn()} onSelectionChange={vi.fn()} onAction={handleLayerNavigatorAction} />
    );
  }
  render(<Editor />);
  return history;
}

const setHidden = (ids: readonly string[], hidden: boolean) => (elements: readonly El[]) =>
  elements.map((element) => (ids.includes(element.id) ? { ...element, hidden } : element));
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const draftButton = () => screen.queryByRole("button", { name: /밑그림 \d+개/u });

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  setStudioColoredLayers(new Set());
  useI18n.setState({ lang: "ko" });
});

describe("밑그림 한 번에 숨기기", () => {
  it("보이는 밑그림을 커밋 한 번으로 숨기고, 다시 누르면 손으로 꺼 둔 것만 꺼진 채로 남는다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    expect(panel.commits()).toBe(1);
    expect(panel.hidden()).toEqual(["rough", "conti", "off"]);
    fireEvent.click(button("밑그림 2개 다시 보이기"));
    expect(panel.commits()).toBe(2);
    expect(panel.hidden()).toEqual(["off"]);
    expect(button("밑그림 2개 숨기기")).toBeTruthy();
  });

  it("패널을 닫았다 열어도 무엇을 숨겼는지 기억하고, 페이지마다 따로 기억한다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    const hiddenPage = [...DRAFTS].map((element) => (element.layerRole ? { ...element, hidden: true } : element));
    panel.unmount();
    const reopened = openPanel(hiddenPage);
    fireEvent.click(button("밑그림 2개 다시 보이기"));
    expect(reopened.hidden()).toEqual(["off"]);
    reopened.unmount();
    openPanel(hiddenPage, { pageId: "other" });
    expect(button("꺼 둔 밑그림 3개 보이기")).toBeTruthy();
  });

  it("실행 취소로 돌아오면 다시 숨길 수 있다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    panel.edit(() => DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    expect(panel.hidden()).toEqual(["rough", "conti", "off"]);
  });

  it("숨긴 뒤 손으로 켰다가 다시 끈 레이어는 되돌리기로 켜지 않는다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    panel.edit(setHidden(["conti"], false));
    panel.edit(setHidden(["conti"], true));
    fireEvent.click(button("밑그림 1개 다시 보이기"));
    expect(panel.hidden()).toEqual(["conti", "off"]);
  });

  it("숨긴 동안 손으로 켠 밑그림과 새로 그은 밑그림은 되돌리기가 끄지 않는다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    panel.edit((elements) => [...setHidden(["off"], false)(elements), stroke("new", { layerRole: "rough" })]);
    fireEvent.click(button("밑그림 2개 다시 보이기"));
    expect(panel.hidden()).toEqual([]);
  });

  it("숨기기를 취소했다가 다시 실행해도 손으로 꺼 둔 것은 꺼진 채로 둔다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    panel.travel(0);
    panel.travel(1);
    fireEvent.click(button("꺼 둔 밑그림 2개 보이기"));
    expect(panel.hidden()).toEqual(["off"]);
  });

  it("다시 보이기를 취소해도 손으로 꺼 둔 것을 잊지 않는다. 숨긴 동안 손으로 끈 것도 그렇다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    panel.edit(setHidden(["conti"], false));
    panel.edit(setHidden(["conti"], true));
    fireEvent.click(button("밑그림 1개 다시 보이기"));
    panel.travel(3);
    fireEvent.click(button("꺼 둔 밑그림 1개 보이기"));
    expect(panel.hidden()).toEqual(["conti", "off"]);
  });

  it("손으로 끈 일까지 취소했다가 모두 다시 실행해도 꺼 둔 것을 기억한다", () => {
    const panel = openPanel(DRAFTS.map((element) => ({ ...element, hidden: undefined }) as El));
    panel.edit(setHidden(["off"], true));
    fireEvent.click(button("밑그림 2개 숨기기"));
    for (const step of [1, 0, 1, 2]) panel.travel(step);
    fireEvent.click(button("꺼 둔 밑그림 2개 보이기"));
    expect(panel.hidden()).toEqual(["off"]);
  });

  it("손으로 꺼 둔 것만 남았으면 그것을 보인다", () => {
    const panel = openPanel(DRAFTS);
    fireEvent.click(button("밑그림 2개 숨기기"));
    fireEvent.click(button("밑그림 2개 다시 보이기"));
    panel.edit((elements) => elements.filter(({ id }) => id !== "rough" && id !== "conti"));
    fireEvent.click(button("꺼 둔 밑그림 1개 보이기"));
    expect(panel.hidden()).toEqual([]);
  });

  it("모두 손으로 꺼 두었으면 되돌리기라고 하지 않고 꺼 둔 것을 보인다", () => {
    const panel = openPanel(setHidden(["rough", "conti"], true)(DRAFTS));
    fireEvent.click(button("꺼 둔 밑그림 3개 보이기"));
    expect(panel.hidden()).toEqual([]);
  });
});

describe("긋자마자 밑그림 숨기기", () => {
  const sketch = (id: string, hidden = false) => stroke(id, { groupId: "draft", layerRole: "rough", hidden });

  it("아직 원고에 들어가지 않은 획도 함께 숨기고 함께 되돌린다. 실행 취소는 획과 숨기기가 따로다", () => {
    const history = openPanelWhileDrawing([sketch("a"), sketch("b")], [sketch("new")]);
    fireEvent.click(button("밑그림 2개 숨기기"));
    expect(history).toEqual([["a", "b", "new"], ["a 꺼짐", "b 꺼짐", "new 꺼짐"]]);
    fireEvent.click(button("밑그림 3개 다시 보이기"));
    expect(history.at(-1)).toEqual(["a", "b", "new"]);
  });

  it("같은 레이어에 손으로 꺼 둔 밑그림이 있어도 방금 그은 획을 숨기고, 되돌리면 꺼 둔 것만 꺼진 채로 남는다", () => {
    const history = openPanelWhileDrawing([sketch("a"), sketch("off", true)], [sketch("new")]);
    fireEvent.click(button("밑그림 1개 숨기기"));
    expect(history.at(-1)).toEqual(["a 꺼짐", "off 꺼짐", "new 꺼짐"]);
    fireEvent.click(button("밑그림 2개 다시 보이기"));
    expect(history.at(-1)).toEqual(["a", "off 꺼짐", "new"]);
  });

  it("꺼 둔 밑그림을 보이려고 눌렀으면 방금 그은 획을 숨기지 않는다", () => {
    const history = openPanelWhileDrawing([sketch("a", true), sketch("b", true)], [sketch("new")]);
    fireEvent.click(button("꺼 둔 밑그림 2개 보이기"));
    expect(history.at(-1)).toEqual(["a", "b", "new"]);
  });
});

describe("밑그림 파랗게 보기", () => {
  const groups: LayerGroup[] = [{ id: "draft", name: "스케치" }];
  const sketch = DRAFTS.map((element) => (element.layerRole ? { ...element, groupId: "draft" } : element));

  it("밑그림만 화면에서 파랗게 보이게 하고 원고에는 아무것도 남기지 않는다", () => {
    const panel = openPanel(sketch, { groups });
    const toggle = button("파랗게 보기");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(panel.blue()).toEqual(["rough", "conti", "off"]);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    // 같은 레이어에 이어 그은 획도 파랗게 보인다.
    panel.edit((elements) => [...elements, stroke("new", { groupId: "draft", layerRole: "rough" })]);
    expect(panel.blue()).toEqual(["rough", "conti", "off", "new"]);
    fireEvent.click(toggle);
    expect(panel.blue()).toEqual([]);
    expect(panel.commits()).toBe(1);
  });

  it("읽기 전용 화면에서도 켤 수 있다", () => {
    const panel = openPanel(sketch, { groups, readOnly: true });
    fireEvent.click(button("파랗게 보기"));
    expect(panel.blue()).toEqual(["rough", "conti", "off"]);
  });

  it("레이어 줄의 단추는 함께 고른 레이어를 모두 바꾸고, 보는 색이 바뀌지 않는 지우개 획에는 없다", () => {
    const panel = openPanel([...sketch, stroke("erase", { mode: "eraser" })], { groups, selectedIds: ["ink", "rough", "erase"] });
    expect(screen.queryByRole("button", { name: "erase 레이어 컬러 켜기" })).toBeNull();
    fireEvent.click(button("ink 레이어 컬러 켜기"));
    expect(panel.blue()).toEqual(["rough", "ink"]);
    fireEvent.click(button("rough 레이어 컬러 끄기"));
    expect(panel.blue()).toEqual([]);
  });

  it("영어 화면의 단추에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    openPanel(sketch, { groups });
    expect(button("Show in blue").outerHTML).not.toMatch(/[가-힣]/u);
  });
});

describe("무엇을 밑그림으로 세는지", () => {
  it("따라 그리려고 깐 포즈 틀과 «밑그림 (인쇄 제외)» 폴더에 든 것도 센다. 역할을 정한 것은 역할을 따른다", () => {
    const groups: LayerGroup[] = [{ id: "draft", name: "밑그림 (인쇄 제외)" }, { id: "ink", name: "펜터치 원화" }];
    const panel = openPanel([
      stroke("pose", { emeresSourceId: "pose-1" }), stroke("sketch", { groupId: "draft" }), stroke("kept", { groupId: "draft", layerRole: "lineart" }), stroke("line", { groupId: "ink" }),
    ], { groups });
    fireEvent.click(button("밑그림 2개 숨기기"));
    expect(panel.hidden()).toEqual(["pose", "sketch"]);
  });

  it("화면 언어가 무엇이든 템플릿이 만든 인쇄 제외 폴더에 든 것을 센다", () => {
    const template = BUILTIN_STUDIO_LAYER_TEMPLATES.find(({ id }) => id === "builtin-manga-monochrome")!;
    const languages: readonly ((ko: string, en: string) => string)[] = [(ko) => ko, (_ko, en) => en, (_ko, en) => `[ja] ${en}`];
    const names = languages.map((bt) => layerTemplateInLanguage(bt, template).groups[0]!.name);
    expect(names).toEqual(["밑그림 (인쇄 제외)", "Rough (not printed)", "Rough (not printed)"]);
    for (const name of names) expect(isStudioDraftElement({ groupId: "draft" }, [{ id: "draft", name }])).toBe(true);
    // 폴더 이름을 바꾸면 더는 인쇄에서 빠진다고 적혀 있지 않다.
    expect(isStudioDraftElement({ groupId: "draft" }, [{ id: "draft", name: "메모" }])).toBe(false);
  });

  it("컷은 밑그림 역할을 정해도 밑그림으로 세지 않는다. 숨기면 안에 그린 그림까지 달라진다", () => {
    openPanel([{ id: "cut", type: "frame", x: 0, y: 0, width: 10, height: 10, layerRole: "storyboard" } as unknown as El]);
    expect(draftButton()).toBeNull();
  });

  it("꺼 둔 폴더에 든 밑그림은 세지 않는다. 폴더를 켜야 보인다", () => {
    openPanel([stroke("sketch", { groupId: "draft", layerRole: "rough" })], { groups: [{ id: "draft", name: "스케치", hidden: true }] });
    expect(draftButton()).toBeNull();
  });

  it("밑그림이 없거나 되돌리기 기록이 없는 마스터 편집이면 단추가 없다", () => {
    openPanel([stroke("ink")]);
    expect(draftButton()).toBeNull();
    cleanup();
    openPanel(DRAFTS, { pageId: null });
    expect(draftButton()).toBeNull();
  });

  it("읽기 전용이면 누를 수 없다", () => {
    openPanel(DRAFTS, { readOnly: true });
    expect(button("밑그림 2개 숨기기").disabled).toBe(true);
  });

  it("영어 화면의 단추에는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    openPanel(DRAFTS);
    for (const name of ["Hide drafts (2)", "Show drafts again (2)", "Hide drafts (2)"]) {
      expect(button(name).outerHTML).not.toMatch(/[가-힣]/u);
      fireEvent.click(button(name));
    }
    cleanup();
    localStorage.clear();
    openPanel(setHidden(["rough", "conti"], true)(DRAFTS));
    expect(button("Show hidden drafts (3)").outerHTML).not.toMatch(/[가-힣]/u);
  });
});
