import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { buildPracticeCopyPages } from "../studio-sample-manuscript-seed";
import { planStudioVerticalSpace } from "../page/studio-shift-drawing";
import { describe, expect, it, vi } from "vitest";
import { runStudioInsertClip } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { autoColorPairProject, createAutoColorPairFixture } from "../fill/studio-auto-color-layer-pair-test-fixture";
import { planStudioAutoColorResultBundle } from "../export/studio-auto-color-result-plan";
import { buildClipboardPayload, planClipboardPaste } from "../studio-page-meta";
import { duplicateMirroredPage, duplicatePageState } from "../workspace/pages";
import type { El } from "../studio-element-model";
import { remapStudioAutoColorLayerPairCopies } from "./studio-auto-color-layer-pair-copy";

function ids() { let n = 0; return () => "copy-" + ++n; }

describe("자동채색 관계를 보존하거나 분리하는 실제 복제 경로", () => {
  it.each(["trace", "study"] as const)("%s 연습 원고는 배경을 포함한 네 장의 관계를 새 원고 ID로 옮겨 저장한다", mode => {
    const elements = createAutoColorPairFixture({}, true), before = JSON.stringify(elements);
    const page = { id: "page", bg: "#fff", bgGrad: null, canvasH: 900, elements };
    const copied = buildPracticeCopyPages([page], "practice", mode)[0];
    if (!copied) throw new Error("연습 원고 없음");
    const plan = planStudioAutoColorResultBundle(copied.elements, "color-result-1--practice");
    expect(plan.slots.map(slot => slot.layer.id)).toEqual(elements.map(element => element.id + "--practice"));
    const project = { version: 2 as const, title: "연습", pagesList: [copied] };
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project))).pagesList[0]?.elements).toEqual(copied.elements);
    expect(JSON.stringify(elements)).toBe(before);
  });
  it("페이지 중간에 여백을 넣어도 네 장을 나누지 않고 함께 옮겨, 관계와 저장이 그대로다", () => {
    const elements = createAutoColorPairFixture({}, true), before = JSON.stringify(elements);
    const { ok, elements: next, canvasH } = planStudioVerticalSpace({ elements, canvasW: 1200, canvasH: 900 }, { operation: "insertion", baseline: 50, amount: 20 });
    const moved = next as typeof elements;
    expect({ ok, canvasH }).toEqual({ ok: true, canvasH: 920 });
    expect(moved.map(({ id, autoColorLayerPair }) => ({ id, autoColorLayerPair }))).toEqual(elements.map(({ id, autoColorLayerPair }) => ({ id, autoColorLayerPair })));
    expect(new Set(moved.map((element) => JSON.stringify([element.x, element.y, element.width, element.height]))).size).toBe(new Set(elements.map((element) => JSON.stringify([element.x, element.y, element.width, element.height]))).size);
    expect(planStudioAutoColorResultBundle(moved, moved.find((element) => element.autoColorLayerPair?.role === "color")?.id).slots).toHaveLength(planStudioAutoColorResultBundle(elements, elements.find((element) => element.autoColorLayerPair?.role === "color")?.id).slots.length);
    expect(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(autoColorPairProject(moved)))).pagesList[0]?.elements).toEqual(moved);
    expect(JSON.stringify(elements)).toBe(before);
  });
  it.each(["page", "mirror"] as const)("%s 전체 복제는 세 ID와 상대 관계를 함께 바꾸며 원본을 유지한다", kind => {
    const elements = createAutoColorPairFixture(), before = JSON.stringify(elements);
    const page = { id: "page", bg: "#fff", bgGrad: null, canvasH: 900, elements };
    const copied = kind === "page" ? duplicatePageState(page, ids()) : duplicateMirroredPage(page, ids(), 1200);
    const base = copied.elements.find(element => element.autoColorLayerPair?.role === "color");
    const plan = planStudioAutoColorResultBundle(copied.elements, base?.id);
    expect(plan.slots.map(slot => slot.layer.id)).toEqual(copied.elements.map(element => element.id));
    expect(plan.slots.every(slot => slot.layer.id.startsWith("copy-"))).toBe(true);
    expect(plan.pair.sourceLayerId).not.toBe("color-source");
    expect(JSON.stringify(elements)).toBe(before);
  });
  it("세 장을 함께 붙여넣으면 현재 문서에 새 관계를 만든다", () => {
    const elements = createAutoColorPairFixture();
    const payload = buildClipboardPayload(elements, { pageId: "old", canvasW: 1200, canvasH: 900 }, 1);
    const planned = planClipboardPaste(payload, { pageId: "new", canvasW: 1200, canvasH: 900 }, ids());
    expect(planned?.els).toHaveLength(3);
    const copied = planned!.els as unknown as El[];
    expect(planStudioAutoColorResultBundle(copied, "copy-2").pair).toMatchObject({
      sourceLayerId: "copy-1", baseLayerId: "copy-2", lineartLayerId: "copy-3",
    });
  });
  it.each([{ indices: [1] }, { indices: [1, 2] }])("부분 복사 %j는 metadata를 제거해 원래 묶음으로 이어지지 않는다", ({ indices }) => {
    const elements = createAutoColorPairFixture(), before = JSON.stringify(elements);
    const payload = buildClipboardPayload(indices.map(index => elements[index]), { canvasW: 1200, canvasH: 900 }, 1);
    const planned = planClipboardPaste(payload, { pageId: "new", canvasW: 1200, canvasH: 900 }, ids());
    expect(planned?.els.every(element => !Object.hasOwn(element, "autoColorLayerPair"))).toBe(true);
    expect(() => planStudioAutoColorResultBundle([...elements, ...planned!.els] as El[], "copy-1")).toThrow("선택");
    expect(JSON.stringify(elements)).toBe(before);
  });
  it.each([true, false])("저장한 클립의 전체 묶음 여부 %s를 새 ID 삽입 경로에서 반영한다", complete => {
    const family = createAutoColorPairFixture(), before = JSON.stringify(family);
    const selected = complete ? family : family.slice(1);
    const commit = vi.fn((_next: El[]) => true), setError = vi.fn();
    runStudioInsertClip({
      clip: { id: "clip", name: "채색 클립", createdAt: 1, els: selected }, setError,
      spawnCenter: () => [360, 450],
      shiftEl: (element, dx, dy) => {
        if (element.type !== "image") throw new Error("이미지 fixture 필요");
        return { ...element, x: element.x + dx, y: element.y + dy };
      },
      masterEditMode: false, groups: [], elements: [], commit, setMenu: vi.fn(), setTool: vi.fn(),
    });
    expect(setError).not.toHaveBeenCalled(); expect(commit).toHaveBeenCalledOnce();
    const inserted = commit.mock.calls[0]![0];
    expect(inserted).toHaveLength(selected.length);
    expect(inserted.every(element => !family.some(original => original.id === element.id))).toBe(true);
    if (complete) {
      const color = inserted.find(element => element.type === "image" && element.autoColorLayerPair?.role === "color");
      expect(planStudioAutoColorResultBundle(inserted, color?.id).slots.map(slot => slot.layer.id)).toEqual(inserted.map(element => element.id));
    } else expect(inserted.every(element => !Object.hasOwn(element, "autoColorLayerPair"))).toBe(true);
    expect(JSON.stringify(family)).toBe(before);
  });

  it("상대 tuple이 다르면 전체 복제에서도 연결을 보존하지 않는다", () => {
    const elements = createAutoColorPairFixture();
    const copied = elements.map((element, index) => ({ ...element, id: "copy-" + index }));
    copied[2] = { ...copied[2]!, autoColorLayerPair: { ...elements[2]!.autoColorLayerPair!, sourceLayerId: "other" } };
    const mapped = remapStudioAutoColorLayerPairCopies(copied, new Map(elements.map((element, index) => [element.id, "copy-" + index])));
    expect(mapped.every(element => element.autoColorLayerPair === undefined)).toBe(true);
  });
  it("ID만 바꾼 오래된 복사본과 관계 없는 같은 이름 이미지를 묶지 않는다", () => {
    const elements = createAutoColorPairFixture(), base = elements[1]!;
    expect(() => planStudioAutoColorResultBundle([...elements, { ...base, id: "stale" }], "stale")).toThrow("연결");
    const legacy = { ...base, id: "legacy", autoColorLayerPair: undefined };
    expect(() => planStudioAutoColorResultBundle([...elements, legacy], "legacy")).toThrow("선택");
    expect(() => planStudioAutoColorResultBundle(elements, elements[0]?.id)).toThrow("선택");
  });
});
