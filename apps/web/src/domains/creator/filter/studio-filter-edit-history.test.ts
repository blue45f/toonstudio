// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  STUDIO_FILTER_EDIT_HISTORY_LIMIT,
  STUDIO_FILTER_EDIT_HISTORY_MERGE_MS,
  commitStudioFilterEditHistory,
  createStudioFilterEditHistory,
  isStudioFilterEditTextEntryTarget,
  redoStudioFilterEditHistory,
  replaceStudioFilterEditHistoryPresent,
  studioFilterEditChange,
  studioFilterEditHistoryShortcut,
  undoStudioFilterEditHistory,
} from "./studio-filter-edit-history";
import { STUDIO_FILTER_EDIT_HISTORY_I18N_EN, STUDIO_FILTER_EDIT_HISTORY_I18N_KO } from "./studio-filter-edit-history-i18n";

interface Snapshot { readonly value: number }

const start = () => createStudioFilterEditHistory<Snapshot>({ value: 0 });

describe("필터 대화상자 실행 취소 기록", () => {
  it("변경마다 한 걸음을 쌓고 되돌리기·다시 하기로 오간다", () => {
    let history = start();
    history = commitStudioFilterEditHistory(history, { value: 1 }, 0);
    history = commitStudioFilterEditHistory(history, { value: 2 }, 10);
    history = undoStudioFilterEditHistory(history);
    expect(history.present.value).toBe(1);
    expect(history.future.map((step) => step.value)).toEqual([2]);
    history = undoStudioFilterEditHistory(history);
    expect(history.present.value).toBe(0);
    expect(undoStudioFilterEditHistory(history)).toBe(history);
    history = redoStudioFilterEditHistory(redoStudioFilterEditHistory(history));
    expect(history.present.value).toBe(2);
    expect(redoStudioFilterEditHistory(history)).toBe(history);
  });

  it("되돌린 뒤 새로 바꾸면 다시 하기 목록을 버린다", () => {
    let history = commitStudioFilterEditHistory(start(), { value: 1 }, 0);
    history = undoStudioFilterEditHistory(history);
    history = commitStudioFilterEditHistory(history, { value: 5 }, 10);
    expect(history.future).toEqual([]);
    expect(history.past.map((step) => step.value)).toEqual([0]);
  });

  it("같은 묶음 키는 마지막 변경 뒤 묶음 간격 안이면 한 걸음으로 묶는다", () => {
    let history = start();
    history = commitStudioFilterEditHistory(history, { value: 1 }, 0, "slider:a");
    history = commitStudioFilterEditHistory(history, { value: 2 }, 600, "slider:a");
    // 간격은 마지막 변경부터 잰다(묶음이 시작된 때부터가 아니다).
    history = commitStudioFilterEditHistory(history, { value: 3 }, 600 + STUDIO_FILTER_EDIT_HISTORY_MERGE_MS, "slider:a");
    expect(history.past.map((step) => step.value)).toEqual([0]);
    history = commitStudioFilterEditHistory(history, { value: 4 }, 1700 + STUDIO_FILTER_EDIT_HISTORY_MERGE_MS, "slider:a");
    expect(history.past.map((step) => step.value)).toEqual([0, 3]);
    history = commitStudioFilterEditHistory(history, { value: 5 }, 1701 + STUDIO_FILTER_EDIT_HISTORY_MERGE_MS, "slider:b");
    history = commitStudioFilterEditHistory(history, { value: 6 }, 1702 + STUDIO_FILTER_EDIT_HISTORY_MERGE_MS);
    history = commitStudioFilterEditHistory(history, { value: 7 }, 1703 + STUDIO_FILTER_EDIT_HISTORY_MERGE_MS);
    expect(history.past.map((step) => step.value)).toEqual([0, 3, 4, 5, 6]);
  });

  it("되돌리기와 현재 걸음 바꾸기는 묶음을 끊는다", () => {
    let history = commitStudioFilterEditHistory(start(), { value: 1 }, 0, "slider:a");
    history = replaceStudioFilterEditHistoryPresent(history, { value: 1 });
    expect(history.past.map((step) => step.value)).toEqual([0]);
    history = commitStudioFilterEditHistory(history, { value: 2 }, 10, "slider:a");
    expect(history.past.map((step) => step.value)).toEqual([0, 1]);
    history = undoStudioFilterEditHistory(history);
    history = commitStudioFilterEditHistory(history, { value: 3 }, 20, "slider:a");
    expect(history.past.map((step) => step.value)).toEqual([0, 1]);
    expect(history.present.value).toBe(3);
  });

  it("걸음은 최근 것부터 정해진 수만 남긴다", () => {
    let history = start();
    for (let value = 1; value <= STUDIO_FILTER_EDIT_HISTORY_LIMIT + 5; value += 1) {
      history = commitStudioFilterEditHistory(history, { value }, value);
    }
    expect(history.past).toHaveLength(STUDIO_FILTER_EDIT_HISTORY_LIMIT);
    expect(history.past[0]?.value).toBe(5);
  });
});

describe("필터 대화상자 실행 취소 단축키", () => {
  const key = (init: Partial<Parameters<typeof studioFilterEditHistoryShortcut>[0]>) =>
    studioFilterEditHistoryShortcut({ key: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...init });

  it("Ctrl/⌘+Z 는 되돌리기, Ctrl/⌘+Shift+Z·Ctrl/⌘+Y 는 다시 하기다", () => {
    expect(key({ key: "z", ctrlKey: true })).toBe("undo");
    expect(key({ key: "z", metaKey: true })).toBe("undo");
    expect(key({ key: "Z", ctrlKey: true, shiftKey: true })).toBe("redo");
    expect(key({ key: "y", ctrlKey: true })).toBe("redo");
    expect(key({ key: "Y", ctrlKey: true, shiftKey: true })).toBeNull();
    expect(key({ key: "z" })).toBeNull();
    expect(key({ key: "z", ctrlKey: true, altKey: true })).toBeNull();
  });

  it("영문이 아닌 글자는 물리 키로 보고, 영문 글자는 자판 배치를 따른다", () => {
    expect(key({ key: "ㅋ", code: "KeyZ", ctrlKey: true })).toBe("undo");
    expect(key({ key: "ㅛ", code: "KeyY", ctrlKey: true })).toBe("redo");
    expect(key({ key: ";", code: "KeyZ", ctrlKey: true })).toBeNull();
  });

  it("글자를 고치는 칸만 브라우저 되돌리기에 맡긴다", () => {
    const input = (type: string) => Object.assign(document.createElement("input"), { type });
    expect(isStudioFilterEditTextEntryTarget(input("search"))).toBe(true);
    expect(isStudioFilterEditTextEntryTarget(input("text"))).toBe(true);
    expect(isStudioFilterEditTextEntryTarget(document.createElement("textarea"))).toBe(true);
    expect(isStudioFilterEditTextEntryTarget(input("range"))).toBe(false);
    expect(isStudioFilterEditTextEntryTarget(input("checkbox"))).toBe(false);
    expect(isStudioFilterEditTextEntryTarget(document.createElement("button"))).toBe(false);
    expect(isStudioFilterEditTextEntryTarget(null)).toBe(false);
  });

  it("문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_FILTER_EDIT_HISTORY_I18N_EN).sort()).toEqual(Object.keys(STUDIO_FILTER_EDIT_HISTORY_I18N_KO).sort());
  });
});

describe("단일 필터 초안 변경 판정", () => {
  type Draft = Readonly<Record<string, unknown>> & { readonly kind: string };
  const studioFilterEditChangeOf = (previous: Draft, next: Draft) => studioFilterEditChange(previous, next);

  it("바뀐 최상위 필드 하나를 묶음 키로 쓰고, 값 묶음은 안의 값 이름까지 붙인다", () => {
    const blur = { kind: "motion-blur", distance: 12, angle: -45 };
    expect(studioFilterEditChangeOf(blur, { ...blur, distance: 20 })).toEqual({ changed: true, mergeKey: "motion-blur:distance" });
    expect(studioFilterEditChangeOf(blur, { ...blur, distance: 20, angle: 0 })).toEqual({ changed: true, mergeKey: null });
    expect(studioFilterEditChangeOf(blur, { ...blur })).toEqual({ changed: false, mergeKey: null });
    expect(studioFilterEditChangeOf(blur, { kind: "gaussian-blur", radius: 4 })).toEqual({ changed: true, mergeKey: null });
    const pack = { kind: "vignette", values: { amount: 0.5, size: 0.4 } };
    expect(studioFilterEditChangeOf(pack, { ...pack, values: { ...pack.values, size: 0.6 } }))
      .toEqual({ changed: true, mergeKey: "vignette:values.size" });
    expect(studioFilterEditChangeOf(pack, { ...pack, values: { amount: 0.2, size: 0.6 } }))
      .toEqual({ changed: true, mergeKey: "vignette:values" });
    expect(studioFilterEditChangeOf(pack, { ...pack, values: { ...pack.values } })).toEqual({ changed: false, mergeKey: null });
    const curve = { kind: "color-curves", curve: [{ x: 0, y: 0 }] };
    expect(studioFilterEditChangeOf(curve, { ...curve, curve: [{ x: 0, y: 0.1 }] })).toEqual({ changed: true, mergeKey: "color-curves:curve" });
  });
});
