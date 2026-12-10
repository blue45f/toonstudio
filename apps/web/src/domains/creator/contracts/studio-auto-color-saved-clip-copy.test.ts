import { describe, expect, it, vi } from "vitest";

import { planStudioAutoColorResultBundle } from "../export/studio-auto-color-result-plan";
import { autoColorPairProject, createAutoColorPairFixture } from "../fill/studio-auto-color-layer-pair-test-fixture";
import { prepareStudioSavedClipElements } from "../studio-clips";
import { runStudioInsertClip } from "../studio-cuttoon-edit/studio-host-wave6-content-insert-helpers";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../studio-project-file";

import type { El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";

function reinsertClip(els: readonly El[], existing: readonly El[], masterEditMode: boolean) {
  const commit = vi.fn((_next: El[], _extra?: Partial<PageState>) => true);
  const setError = vi.fn();
  runStudioInsertClip({
    clip: { id: "saved-color", name: "저장한 채색", createdAt: 1, els: prepareStudioSavedClipElements(els) },
    setError, spawnCenter: () => [400, 500],
    shiftEl: (element, dx, dy) => {
      if (element.type !== "image") throw new Error("이미지 클립 fixture 필요");
      return { ...element, x: element.x + dx, y: element.y + dy };
    },
    masterEditMode, groups: [], elements: existing, commit, setMenu: vi.fn(), setTool: vi.fn(),
  });
  expect(setError).not.toHaveBeenCalled(); expect(commit).toHaveBeenCalledTimes(1);
  const next = commit.mock.calls[0]?.[0];
  if (!next) throw new Error("클립 삽입 결과 없음");
  return next;
}

describe("저장한 채색 클립의 실제 재삽입과 저장", () => {
  it.each([false, true])("마스터=%s 전체 클립은 새 네 ID로 연결하고 기존 문서 묶음을 보존한다", masterEditMode => {
    const original = createAutoColorPairFixture({}, true), before = JSON.stringify(original);
    const next = reinsertClip(original, original, masterEditMode);
    const oldIds = new Set(original.map(element => element.id));
    const inserted = next.filter(element => !oldIds.has(element.id));
    expect(inserted).toHaveLength(4);
    const base = inserted.find(element => element.type === "image" && element.autoColorLayerPair?.role === "color");
    const copiedPlan = planStudioAutoColorResultBundle(next, base?.id);
    expect(copiedPlan.slots.map(slot => slot.layer.id)).toEqual(inserted.map(element => element.id));
    expect(copiedPlan.slots.every(slot => !oldIds.has(slot.layer.id))).toBe(true);
    expect(planStudioAutoColorResultBundle(next, "color-result-1").slots.map(slot => slot.layer.id)).toEqual(original.map(element => element.id));
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(autoColorPairProject(next)))).pagesList[0]?.elements).toEqual(next);
    expect(JSON.stringify(original)).toBe(before);
  });
  it.each([{ indices: [1] }, { indices: [1, 2] }])("일부만 저장한 클립 %j는 이전 묶음에서 분리한다", ({ indices }) => {
    const original = createAutoColorPairFixture({}, true), before = JSON.stringify(original);
    const next = reinsertClip(original.filter((_, index) => indices.includes(index)), original, false);
    const oldIds = new Set(original.map(element => element.id));
    const inserted = next.filter(element => !oldIds.has(element.id));
    expect(inserted).toHaveLength(indices.length);
    expect(inserted.every(element => element.type !== "image" || element.autoColorLayerPair === undefined)).toBe(true);
    expect(() => planStudioAutoColorResultBundle(next, inserted[0]?.id)).toThrow("선택");
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(autoColorPairProject(next)))).pagesList[0]?.elements).toEqual(next);
    expect(JSON.stringify(original)).toBe(before);
  });
});
