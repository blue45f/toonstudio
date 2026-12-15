import { describe, expect, it, vi } from "vitest";
import type { El } from "../studio-element-model";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import { resolveStudioInspectorInteractionPolicy } from "../inspector/inspector-interaction-policy";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { planStudioAutoColorHints } from "../studio-auto-color-hints";
import type { StudioAutoColorLayerPairHostModel } from "./useStudioAutoColorLayerPairHost";
import type { StudioAutoColorWorkflowImage, StudioAutoColorWorkflowBasis, StudioAutoColorWorkflowOwnedReceipt, StudioAutoColorWorkflowPrepared, StudioAutoColorWorkflowRecipe } from "./studio-auto-color-workflow-contract";
import { createStudioAutoColorWorkflowHost } from "./studio-auto-color-workflow-host";
import { AUTO_COLOR_TEST_PNG } from "./studio-auto-color-layer-pair-test-fixture";
import { createStudioMutationAuthorityTestHarness } from "../studio-cuttoon-editor/runtime/studio-mutation-authority.test-helper";

function layer(id: string, patch: Partial<StudioAutoColorWorkflowImage> = {}): StudioAutoColorWorkflowImage {
  return { id, type: "image", src: AUTO_COLOR_TEST_PNG, x: 0, y: 0, width: 10, height: 10, rotation: 0, ...patch };
}
const recipe: StudioAutoColorWorkflowRecipe = {
  sourceLayerId: "source", character: { kind: "image", layerId: "character" }, backgroundLayerId: "hint-background", splitBackground: true,
};
const output = { baseDataUrl: AUTO_COLOR_TEST_PNG, lineDataUrl: AUTO_COLOR_TEST_PNG, backgroundDataUrl: AUTO_COLOR_TEST_PNG, width: 1, height: 1 };
function prepared(background = true): StudioAutoColorWorkflowPrepared {
  const sourceImage = { width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) };
  return { sourceImage, plan: planStudioAutoColorHints({ image: sourceImage, seeds: [{ id: "seed", x: 0, y: 0, color: [200, 50, 20, 255] }] }),
    backgroundSeeds: [], backgroundStatus: background ? "separated" : "disabled" };
}
function harness(projectCommit: (elements: El[]) => El[] = elements => elements) {
  const route = parseStudioWorkspaceRoute({ pathname: "/studio/canvas" });
  if (!route.valid) throw new Error("fixture 경로 오류");
  const source = layer("source"), initial = [source, layer("character"), layer("hint-background", { hidden: true })];
  const history: El[][] = [];
  const authority = createStudioMutationAuthorityTestHarness();
  let scopeKey = "document/page", toolKey = "select", sequence = 0;
  let model: StudioAutoColorLayerPairHostModel;
  const commit = vi.fn((elements: El[]) => {
    history.push(model.elements.slice());
    const projected = projectCommit(elements);
    model = { ...model, elements: projected, selected: projected.find(value => value.id === model.selected?.id) ?? null };
    return true;
  });
  const setSelectedId = vi.fn((value: string | null | ((previous: string | null) => string | null)) => {
    const id = typeof value === "function" ? value(model.selected?.id ?? null) : value;
    model = { ...model, selected: model.elements.find(element => element.id === id) ?? null };
  });
  model = {
    ...authority.handlers,
    studioRoute: route, masterEditMode: false, currentPageId: "page", selected: source, elements: initial, groups: [],
    selectedImageHasActiveFilters: false, inspectorInteractionPolicy: resolveStudioInspectorInteractionPolicy({
      saving: false, collaborationDocumentLocked: false, activeSurfaceReviewLocked: false, selectedContentMutationLocked: false, masterEditMode: false,
    }), commit, setSelectedId,
  };
  const prepare = vi.fn(async () => prepared());
  const host = createStudioAutoColorWorkflowHost(() => ({ model, scopeKey, toolKey }), () => "result-" + ++sequence, { prepare });
  return {
    host, commit, setSelectedId, prepare, initial, history, authority, get model() { return model; },
    setModel(next: Partial<StudioAutoColorLayerPairHostModel>) { model = { ...model, ...next }; },
    setScope(value: string) { scopeKey = value; }, setTool(value: string) { toolKey = value; },
    change(id: string, patch: Partial<StudioAutoColorWorkflowImage>) {
      const elements = model.elements.map(element => element.id === id && element.type === "image" ? { ...element, ...patch } : element);
      model = { ...model, elements, selected: elements.find(element => element.id === model.selected?.id) ?? null };
    },
    undo() { const elements = history.pop(); if (elements) model = { ...model, elements, selected: elements[0] ?? null }; },
  };
}
function begin(h: ReturnType<typeof harness>, next = recipe, owned?: StudioAutoColorWorkflowOwnedReceipt): StudioAutoColorWorkflowBasis {
  const basis = h.host.begin(next, owned);
  if (!basis) throw new Error("계획 basis 없음");
  return basis;
}
async function applyFirst(h: ReturnType<typeof harness>) {
  const basis = begin(h); await h.host.prepare(basis);
  const result = h.host.apply(output, basis, null, { automatic: true });
  if (!result.ok) throw new Error(result.reason);
  return result.owned;
}

describe("실제 로컬 채색 host의 세 결과 원자 적용과 소유권", () => {
  it("자체 커밋 전 투영만 대기 상태로 보고 새 투영이나 이후 실행 취소를 구분한다", async () => {
    const published: { elements?: El[] } = {};
    const h: ReturnType<typeof harness> = harness(elements => {
      published.elements = elements;
      return h.initial;
    });
    const owned = await applyFirst(h);
    expect(h.host.isOwnCommitProjectionPending?.(owned)).toBe(true);
    expect(h.host.begin(recipe, owned)).toBeNull();

    const canonical = published.elements;
    if (!canonical) throw new Error("커밋된 레이어 없음");
    h.setModel({ elements: canonical, selected: canonical[0] });
    expect(h.host.isOwnCommitProjectionPending?.(owned)).toBe(false);
    expect(h.host.begin(recipe, owned)).not.toBeNull();

    h.setModel({ elements: h.initial, selected: h.initial[0] });
    expect(h.host.isOwnCommitProjectionPending?.(owned)).toBe(false);
    expect(h.host.begin(recipe, owned)).toBeNull();
    expect(h.commit).toHaveBeenCalledOnce();
  });

  it.each([undefined, "ink"])("CRDT 문서에서 배경을 분리해도 원본 그룹(%s)과 두 기존 결과를 유지한다", async groupId => {
    const h = harness();
    if (groupId) {
      h.setModel({ groups: [{ id: groupId, name: "선화" }] });
      h.change("source", { groupId });
    }
    const document = new StudioCrdtDocument();
    try {
      const page = () => ({ id: h.model.currentPageId, elements: h.model.elements, groups: h.model.groups,
        bg: "#ffffff", bgGrad: null, canvasH: 1600 });
      let previous: ReturnType<typeof page>[] = [];
      const publish = () => {
        const next = page();
        publishStudioCrdtSceneGraphDiff(document, previous, [next]);
        const [current] = reconcileStudioCrdtSceneGraphPages([next], document.getStrokes(),
          document.getSceneElements(), document.getPages(), document.getLayerGroups()).pages;
        if (!current) throw new Error("채색 결과가 적용된 페이지가 없습니다.");
        h.setModel({ elements: current.elements });
        previous = [page()];
      };
      publish();
      const strokes = begin(h, { sourceLayerId: "source", character: { kind: "strokes", revision: 1, seeds: [] }, splitBackground: false });
      h.prepare.mockResolvedValueOnce(prepared(false));
      await h.host.prepare(strokes);
      const { backgroundDataUrl: _background, ...pair } = output;
      const first = h.host.apply(pair, strokes, null, { automatic: true });
      if (!first.ok) throw new Error(first.reason);
      publish();
      const basis = begin(h, recipe, first.owned);
      await h.host.prepare(basis);
      const separated = h.host.apply(output, basis, first.owned);
      if (!separated.ok) throw new Error(separated.reason);
      publish();
      expect(separated.owned.outputs.map(image => image.autoColorLayerPair?.role)).toEqual(["background", "color", "lineart"]);
      expect(separated.owned.outputs.slice(1).map(image => image.id)).toEqual(first.owned.outputs.map(image => image.id));
      for (const result of separated.owned.outputs) {
        const image = h.model.elements.find(element => element.id === result.id);
        expect(image).toBeDefined();
        expect(image?.groupId).toBe(groupId);
      }
      expect(h.host.begin(recipe, separated.owned)).not.toBeNull();
    } finally {
      document.destroy();
    }
  });
  it("숨긴 힌트를 읽고 원본과 사용 힌트 보존·세 결과를 한 commit으로 적용하며 이전값 한 번으로 복원한다", async () => {
    const h = harness(), before = structuredClone(h.initial);
    const owned = await applyFirst(h);
    expect(h.commit).toHaveBeenCalledTimes(1); expect(h.history).toHaveLength(1);
    expect(owned.outputs.map(value => value.autoColorLayerPair?.role)).toEqual(["background", "color", "lineart"]);
    expect(h.model.elements.filter(value => ["source", "character", "hint-background"].includes(value.id)).every(value => value.hidden)).toBe(true);
    expect(h.model.selected?.id).toBe("source"); expect(h.setSelectedId).not.toHaveBeenCalled();
    expect(h.initial).toEqual(before);
    h.undo();
    expect(h.model.elements).toEqual(before);
    expect(h.host.begin(recipe, owned)).toBeNull();
  });
  it("문서 투영의 미분류 레이어와 소유권을 맞추고 이후 폴더 변경은 감지한다", async () => {
    // The canonical page projection omits groupId for an ungrouped element.
    const h = harness(elements => elements.map(({ groupId, ...element }) =>
      groupId === undefined ? element : { ...element, groupId }));
    const owned = await applyFirst(h);
    const first = owned.outputs[0];
    if (!first) throw new Error("출력 없음");
    expect(h.host.begin(recipe, owned)).not.toBeNull();
    h.change(first.id, { groupId: "moved" });
    expect(h.host.begin(recipe, owned)).toBeNull();
    expect(h.commit).toHaveBeenCalledOnce();
  });

  it("새 hint src는 새 basis에 캡처하고 본인이 만든 결과 ID만 재사용하여 쌓이지 않게 교체한다", async () => {
    const h = harness(), owned = await applyFirst(h), ids = owned.outputs.map(value => value.id);
    h.change("character", { src: "data:image/png;base64,bmV3" });
    const basis = begin(h, recipe, owned); await h.host.prepare(basis);
    const result = h.host.apply(output, basis, owned, { automatic: true });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.owned.outputs.map(value => value.id)).toEqual(ids);
    expect(h.model.elements).toHaveLength(6); expect(h.commit).toHaveBeenCalledTimes(2);
  });
  it("같은 선화의 역할 변경은 자동 적용을 막고 수동 적용으로 3→2→3 결과를 갱신한다", async () => {
    const h = harness(), first = await applyFirst(h);
    const next: StudioAutoColorWorkflowRecipe = { sourceLayerId: "source", character: { kind: "strokes", revision: 1, seeds: [] }, splitBackground: false };
    h.authority.setLocked(true); h.authority.setLocked(false);
    h.prepare.mockResolvedValue(prepared(false));
    const basis = begin(h, next, first); await h.host.prepare(basis);
    const { backgroundDataUrl: _background, ...two } = output;
    expect(h.host.apply(two, basis, first, { automatic: true }).ok).toBe(false);
    const manual = h.host.apply(two, basis, first);
    expect(manual.ok).toBe(true);
    if (!manual.ok) throw new Error(manual.reason);
    expect(manual.owned.outputs).toHaveLength(2);
    expect(manual.owned.outputs.every(value => value.autoColorLayerPair?.version === 1)).toBe(true);
    expect(h.model.selected?.id).toBe(manual.owned.outputs[0]?.id);
    h.prepare.mockResolvedValue(prepared());
    const thirdBasis = begin(h, recipe, manual.owned); await h.host.prepare(thirdBasis);
    const third = h.host.apply(output, thirdBasis, manual.owned);
    expect(third.ok).toBe(true);
    expect(h.model.elements).toHaveLength(6);
    if (third.ok) expect(third.owned.outputs.find(value => value.autoColorLayerPair?.role === "color")?.id)
      .toBe(first.outputs.find(value => value.autoColorLayerPair?.role === "color")?.id);
  });
  it.each(["src", "geometry", "visibility", "order", "source", "hint-geometry"] as const)(
    "사용자가 바꾼 %s를 덮어쓰지 않는다", async kind => {
      const h = harness(), owned = await applyFirst(h), first = owned.outputs[0];
      if (!first) throw new Error("출력 없음");
      if (kind === "src") h.change(first.id, { src: "changed.png" });
      if (kind === "geometry") h.change(first.id, { x: 50 });
      if (kind === "visibility") h.change(first.id, { hidden: true });
      if (kind === "source") h.change("source", { src: "changed.png" });
      if (kind === "hint-geometry") h.change("character", { width: 20 });
      if (kind === "order") h.setModel({ elements: [...h.model.elements].reverse() });
      expect(h.host.begin(recipe, owned)).toBeNull();
      expect(h.commit).toHaveBeenCalledTimes(1);
    },
  );
  it.each(["document", "source", "hint", "selection", "tool", "permission", "group"] as const)(
    "계산 중 %s 변경은 적용 직전 다시 검사한다", async kind => {
      const h = harness(), basis = begin(h); await h.host.prepare(basis);
      if (kind === "document") h.setScope("different");
      if (kind === "source") h.change("source", { x: 20 });
      if (kind === "hint") h.change("character", { src: "new.png" });
      if (kind === "selection") h.setSelectedId("character");
      if (kind === "tool") h.setTool("draw");
      if (kind === "permission") h.setModel({ inspectorInteractionPolicy: { ...h.model.inspectorInteractionPolicy, page: { disabled: true } } });
      if (kind === "group") { h.change("character", { groupId: "g" }); h.setModel({ groups: [{ id: "g", name: "힌트", hidden: true }] }); }
      expect(h.host.apply(output, basis).ok).toBe(false);
      expect(h.commit).not.toHaveBeenCalled();
    },
  );
  it("중복 역할 ID·숨긴 미소유 원본·잠긴/필터 힌트는 시작하지 않는다", () => {
    const h = harness();
    expect(h.host.begin({ ...recipe, backgroundLayerId: "character" })).toBeNull();
    expect(h.host.begin({ ...recipe, character: { kind: "image", layerId: "source" } })).toBeNull();
    h.change("source", { hidden: true }); expect(h.host.begin(recipe)).toBeNull();
    h.change("source", { hidden: false }); h.change("character", { brightness: 0.2 });
    expect(h.host.begin(recipe)).toBeNull();
    h.change("character", { brightness: 0, locked: true }); expect(h.host.begin(recipe)).toBeNull();
  });
  it("선택 allowlist는 실제 입력과 정확한 결과만 허용한다", async () => {
    const h = harness(), owned = await applyFirst(h);
    h.setSelectedId("character"); expect(h.host.begin(recipe, owned)).not.toBeNull();
    h.setSelectedId(owned.outputs[0]?.id ?? null); expect(h.host.begin(recipe, owned)).not.toBeNull();
    h.setModel({ elements: [...h.model.elements, layer("other")] }); h.setSelectedId("other");
    expect(h.host.begin(recipe, owned)).toBeNull();
    expect(h.host.selectSource("source", owned)).toBe(true);
    expect(h.model.selected?.id).toBe("source");
  });
  it("begin 재검사는 실행을 취소하지 않으며 취소·늦은 결과·외부 abort는 적용하지 않는다", async () => {
    const h = harness(), basis = begin(h);
    const pending: { resolve?: (value: StudioAutoColorWorkflowPrepared) => void } = {};
    h.prepare.mockImplementationOnce(() => new Promise(resolve => { pending.resolve = resolve; }));
    const work = h.host.prepare(basis);
    expect(h.host.begin(recipe)).not.toBeNull();
    pending.resolve?.(prepared()); await work;
    const controller = new AbortController(), other = begin(h);
    await h.host.prepare(other, controller.signal); controller.abort();
    expect(h.host.apply(output, other).ok).toBe(false);
    const third = begin(h); await h.host.prepare(third); h.host.cancel();
    expect(h.host.apply(output, third).ok).toBe(false);
    expect(h.host.apply(output, basis).ok).toBe(false);
    expect(h.commit).not.toHaveBeenCalled();
  });
  it("계산 대기 중 편집 권한이 철회됐다 복구돼도 옛 basis를 거절하고 새 basis는 허용한다", async () => {
    const h = harness(), basis = begin(h);
    const pending: { resolve?: (value: StudioAutoColorWorkflowPrepared) => void } = {};
    h.prepare.mockImplementationOnce(() => new Promise(resolve => { pending.resolve = resolve; }));
    const work = h.host.prepare(basis);
    const rejected = expect(work).rejects.toThrow();
    h.authority.setLocked(true); h.authority.setLocked(false);
    pending.resolve?.(prepared());
    await rejected;
    expect(h.host.apply(output, basis).ok).toBe(false);
    expect(h.commit).not.toHaveBeenCalled();
    const fresh = begin(h); await h.host.prepare(fresh);
    expect(h.host.apply(output, fresh).ok).toBe(true);
    expect(h.commit).toHaveBeenCalledTimes(1);
  });
  it("준비 완료 뒤 권한 세대가 바뀌면 적용을 거절하고 본인이 숨긴 입력은 새 ticket으로 재사용한다", async () => {
    const h = harness(), owned = await applyFirst(h), ids = owned.outputs.map(value => value.id);
    const stale = begin(h, recipe, owned); await h.host.prepare(stale);
    h.authority.setLocked(true); h.authority.setLocked(false);
    expect(h.host.apply(output, stale, owned, { automatic: true }).ok).toBe(false);
    expect(h.commit).toHaveBeenCalledTimes(1);
    const fresh = begin(h, recipe, owned); await h.host.prepare(fresh);
    const result = h.host.apply(output, fresh, owned, { automatic: true });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.owned.outputs.map(value => value.id)).toEqual(ids);
    expect(h.model.elements).toHaveLength(6);
    expect(h.model.elements.filter(value => ["source", "character", "hint-background"].includes(value.id)).every(value => value.hidden)).toBe(true);
    expect(h.commit).toHaveBeenCalledTimes(2);
  });
  it("수동 결과의 source/hint 입력이 in-place 변경돼도 캡처한 snapshot으로 거절한다", async () => {
    const h = harness(), basis = begin(h); await h.host.prepare(basis);
    const source = h.model.elements.find(value => value.id === "source");
    if (!source || source.type !== "image") throw new Error("선화 없음");
    Object.assign(source, { x: 42 });
    expect(h.host.apply(output, basis).ok).toBe(false); expect(h.commit).not.toHaveBeenCalled();
  });
});
