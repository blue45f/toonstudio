import { beforeEach, describe, expect, it, vi } from "vitest";
import { studioProceduralSvgRenderUri, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import type { El } from "../../studio-element-model";
import type { StudioEditorMutationTicket } from "../../workspace/editor-scope";
import { createStudioAuthoringSourceCommands, type StudioAuthoringSourceSnapshot } from "../studio-authoring-source-commands";
import { buildSmartEditorBubbleAsset, type StudioSmartEditorAsset } from "../studio-smart-editor-insertion";
import { buildStudioProceduralSvgAsset } from "../studio-procedural-svg-render";
import { planStudioSelectedProceduralBubbleMerge, type StudioSelectedProceduralBubbleMergePlan } from "../studio-procedural-svg-selection";
import { createDefaultEdProceduralBubbleParams } from "../studio-smart-editor-magic-suite";
import { buildStudioEditableFrame, createStudioEditableFrameSource } from "../studio-editable-frame-builder";

vi.mock("../studio-procedural-svg-render", () => ({ buildStudioProceduralSvgAsset: vi.fn() }));
vi.mock("../studio-procedural-svg-selection", () => ({ planStudioSelectedProceduralBubbleMerge: vi.fn() }));
const renderSource = vi.mocked(buildStudioProceduralSvgAsset);
const mergePlan = vi.mocked(planStudioSelectedProceduralBubbleMerge);
const source: Extract<StudioProceduralSvgSource, { kind: "bubble" }> = { version: 1, generatorVersion: 1, kind: "bubble",
  params: createDefaultEdProceduralBubbleParams("SelfTalk") };
const changed: StudioProceduralSvgSource = { ...source, params: { ...source.params, normalLength: 65 } };
const asset = buildSmartEditorBubbleAsset(changed.params);
function image(id: string, patch: Partial<Extract<El, { type: "image" }>> = {}): Extract<El, { type: "image" }> & { proceduralSvg: StudioProceduralSvgSource } {
  return { id, type: "image", src: studioProceduralSvgRenderUri(source), x: 60, y: 90, width: 400, height: 240,
    rotation: 25, noClip: true, ...patch, proceduralSvg: source };
}
function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve(value: T) { if (!complete) throw new Error("deferred 초기화 실패"); complete(value); } };
}
function environment(elements: readonly El[], selectedIds = [elements[0]?.id ?? "missing"]) {
  let snapshot: StudioAuthoringSourceSnapshot = { pageId: "page-a", selectedIds, elements, groups: [] };
  const access = { canMutate: true, drawing: false, currentTicket: true };
  const ticket: StudioEditorMutationTicket = { authScopeKey: "author", workId: "work-a", accessGeneration: 1, documentGeneration: 2 };
  const commit = vi.fn<(next: El[]) => boolean>((next) => { snapshot = { ...snapshot, elements: next }; return true; });
  const select = vi.fn(), setError = vi.fn();
  const commands = createStudioAuthoringSourceCommands({ getSnapshot: () => snapshot, captureTicket: () => ticket,
    canApplyMutation: (captured) => captured === ticket && access.currentTicket,
    canMutate: () => access.canMutate, isDrawing: () => access.drawing, commit, select, setError });
  return { commands, access, commit, select, setError, get: () => snapshot,
    update: (patch: Partial<StudioAuthoringSourceSnapshot>) => { snapshot = { ...snapshot, ...patch }; } };
}
beforeEach(() => { vi.resetAllMocks(); renderSource.mockResolvedValue(asset); });

describe("생성 원본의 실제 문서 명령", () => {
  it("생성 후 최신 문서에서 대상만 교체하며 이미지 배치·반전·보정·출처를 유지한다", async () => {
    const original = image("vector", { flipped: true, flippedY: true, opacity: 0.7, contrast: 0.2,
      psdRasterSourceId: "retained-lineage", name: "내 말풍선" });
    const unrelated = image("other", { x: 600 });
    const env = environment([original, unrelated]);
    const gate = deferred<StudioSmartEditorAsset>();
    renderSource.mockReturnValueOnce(gate.promise);
    const applying = env.commands.applySource(original, changed);
    const latestOther = { ...unrelated, x: 620, name: "동시 수정" };
    env.update({ elements: [original, latestOther] });
    gate.resolve(asset);
    expect(await applying).toBe(true);
    expect(env.commit).toHaveBeenCalledTimes(1);
    const applied = env.get().elements[0];
    expect(applied).toEqual({ ...original, src: studioProceduralSvgRenderUri(changed), proceduralSvg: changed });
    expect(env.get().elements[1]).toBe(latestOther);
    expect(env.select).toHaveBeenCalledWith(original.id);
    expect(env.setError).toHaveBeenLastCalledWith(null);
  });

  it("요소의 숨은 메타데이터까지 달라졌으면 기존 편집 세션을 재사용하지 않는다", async () => {
    const original = image("vector");
    const env = environment([{ ...original, name: "새 이름" }]);
    expect(await env.commands.applySource(original, changed)).toBe(false);
    expect(renderSource).not.toHaveBeenCalled();
    expect(env.commit).not.toHaveBeenCalled();
  });

  it("계산 중 페이지·선택·전체 대상 지문·잠금·권한·드로잉이 바뀌면 커밋하지 않는다", async () => {
    for (const change of ["page", "selection", "target", "lock", "group-lock", "access", "ticket", "drawing"] as const) {
      const original = image("vector", { groupId: "folder" });
      const env = environment([original, image("other")]);
      env.update({ groups: [{ id: "folder", name: "folder" }] });
      const gate = deferred<StudioSmartEditorAsset>();
      renderSource.mockReturnValueOnce(gate.promise);
      const renderedBefore = renderSource.mock.calls.length;
      const pending = env.commands.applySource(original, changed);
      await vi.waitFor(() => expect(renderSource).toHaveBeenCalledTimes(renderedBefore + 1));
      if (change === "page") env.update({ pageId: "page-b" });
      if (change === "selection") env.update({ selectedIds: ["other"] });
      if (change === "target") env.update({ elements: [{ ...original, brightness: 0.1 }, image("other")] });
      if (change === "lock") env.update({ elements: [{ ...original, locked: true }, image("other")] });
      if (change === "group-lock") env.update({ groups: [{ id: "folder", name: "folder", locked: true }] });
      if (change === "access") env.access.canMutate = false;
      if (change === "ticket") env.access.currentTicket = false;
      if (change === "drawing") env.access.drawing = true;
      gate.resolve(asset);
      expect(await pending, change).toBe(false);
      expect(env.commit, change).not.toHaveBeenCalled();
      expect(env.select, change).not.toHaveBeenCalled();
    }
  });

  it("생성기를 여는 동안 문서를 떠났다 돌아온 이전 ticket은 계산 전에 거절한다", async () => {
    const original = image("vector");
    const env = environment([original]);
    const pending = env.commands.applySource(original, changed);
    env.update({ pageId: "page-b" });
    env.access.currentTicket = false;
    env.update({ pageId: "page-a" });
    expect(await pending).toBe(false);
    expect(renderSource).not.toHaveBeenCalled();
    expect(env.commit).not.toHaveBeenCalled();
    expect(env.select).not.toHaveBeenCalled();
  });

  it("프레임 정점 원본을 다시 샘플링하며 기존 가로·세로 리사이즈 배율과 클립 ID를 보존한다", async () => {
    const built = buildStudioEditableFrame({ id: "panel", source: createStudioEditableFrameSource(12), x: 100, y: 80 });
    if (!built.ok) throw new Error(built.reason);
    const original = { ...built.frame, editableFrame: built.source, width: built.frame.width * 2, height: built.frame.height * 3,
      points: built.frame.points?.map((value, index) => value * (index % 2 === 0 ? 2 : 3)), name: "첫 컷" };
    const child = image("clipped", { frameClipId: original.id, noClip: false });
    const env = environment([original, child]);
    const next: StudioEditableFrameSource = { ...built.source,
      vertices: built.source.vertices.map((vertex, index) => index === 1 ? { ...vertex, cornerRadius: 40 } : vertex) };
    expect(await env.commands.applySource(original, next)).toBe(true);
    expect(renderSource).not.toHaveBeenCalled();
    const after = env.get().elements[0];
    if (!after || after.type !== "frame") throw new Error("프레임 누락");
    expect([after.id, after.x, after.y, after.width, after.height, after.name])
      .toEqual([original.id, original.x, original.y, original.width, original.height, original.name]);
    expect(after.points).not.toEqual(original.points);
    expect(env.get().elements[1]).toBe(child);
    expect(env.commit).toHaveBeenCalledTimes(1);
  });

  it("기존 commit의 거절을 성공으로 보고하지 않는다", async () => {
    const original = image("vector");
    const env = environment([original]);
    env.commit.mockReturnValue(false);
    expect(await env.commands.applySource(original, changed)).toBe(false);
    expect(env.get().elements[0]).toBe(original);
    expect(env.select).not.toHaveBeenCalled();
    expect(env.setError).not.toHaveBeenCalledWith(null);
  });
});

describe("선택 말풍선 병합의 한 번 커밋", () => {
  function plan(): StudioSelectedProceduralBubbleMergePlan {
    const merged: StudioProceduralSvgSource = { version: 1, generatorVersion: 1, kind: "merged-bubble", parts: [
      { params: source.params, matrix: [1, 0, 0, 1, 0, 0] },
      { params: source.params, matrix: [1, 0, 0, 1, 100, 30] },
    ] };
    return { ok: true, survivorId: "a", removedIds: ["b"], asset: { ...asset, proceduralSvg: merged },
      placement: { x: 20, y: 30, width: 400, height: 240, rotation: 0, flipped: false, flippedY: false } };
  }
  it("선택한 두 요소만 합쳐 최신의 다른 요소와 순서를 남긴다", async () => {
    const a = image("a"), b = image("b", { x: 240 }), other = image("other", { y: 400 });
    const env = environment([a, b, other], ["b", "a"]);
    const gate = deferred<StudioSelectedProceduralBubbleMergePlan>();
    mergePlan.mockReturnValueOnce(gate.promise);
    const pending = env.commands.mergeSelected();
    const latestOther = { ...other, name: "새 메모" };
    env.update({ elements: [a, b, latestOther] });
    const result = plan();
    gate.resolve(result);
    expect(await pending).toBe(true);
    expect(mergePlan).toHaveBeenCalledWith([a, b]);
    expect(env.get().elements.map((element) => element.id)).toEqual(["a", "other"]);
    expect(env.get().elements[1]).toBe(latestOther);
    expect(env.get().elements[0]).toMatchObject({ rotation: 0, flipped: false, flippedY: false, x: 20, y: 30 });
    expect(env.commit).toHaveBeenCalledTimes(1);
    expect(env.select).toHaveBeenCalledWith("a");
  });

  it("레이어 사이 끼임·암묵적 컷·그룹의 미지원 변환은 계산 전에 거부한다", async () => {
    const a = image("a"), b = image("b");
    const middle = environment([a, image("other"), b], ["a", "b"]);
    expect(await middle.commands.mergeSelected()).toBe(false);
    const frame: El = { id: "panel", type: "frame", x: 0, y: 0, width: 700, height: 400 };
    const clipping = environment([frame, { ...a, noClip: false }, { ...b, noClip: false }], ["a", "b"]);
    expect(await clipping.commands.mergeSelected()).toBe(false);
    const transformed = environment([{ ...a, groupId: "g" }, { ...b, groupId: "g" }], ["a", "b"]);
    const extendedGroup = { id: "g", name: "그룹", rotation: 30 };
    transformed.update({ groups: [extendedGroup] });
    expect(await transformed.commands.mergeSelected()).toBe(false);
    expect(mergePlan).not.toHaveBeenCalled();
  });

  it("한 장으로 합쳐 얹는 폴더 안의 말풍선은 합치고, 폴더 안팎의 말풍선은 계산 전에 거부한다", async () => {
    const a = image("a", { groupId: "g" }), b = image("b", { groupId: "g" });
    const groups = [{ id: "g", name: "그림자", compositePath: [{ id: "folder", blendMode: "multiply" }] }];
    const across = environment([a, { ...b, groupId: undefined }], ["a", "b"]);
    across.update({ groups });
    expect(await across.commands.mergeSelected()).toBe(false);
    expect(mergePlan).not.toHaveBeenCalled();
    const within = environment([a, b], ["a", "b"]);
    within.update({ groups });
    mergePlan.mockResolvedValueOnce(plan());
    expect(await within.commands.mergeSelected()).toBe(true);
    expect(within.get().elements).toMatchObject([{ id: "a", groupId: "g" }]);
  });

  it("기하 계산 뒤 새 선택 또는 아래로 클리핑 관계가 생기면 기존 원고를 유지한다", async () => {
    for (const mode of ["selection", "clipping"] as const) {
      const a = image("a"), b = image("b"), other = image("other");
      const env = environment([a, b, other], ["a", "b"]);
      const gate = deferred<StudioSelectedProceduralBubbleMergePlan>();
      mergePlan.mockReturnValueOnce(gate.promise);
      const mergedBefore = mergePlan.mock.calls.length;
      const pending = env.commands.mergeSelected();
      await vi.waitFor(() => expect(mergePlan).toHaveBeenCalledTimes(mergedBefore + 1));
      if (mode === "selection") env.update({ selectedIds: ["a"] });
      else env.update({ elements: [a, b, { ...other, clipBelow: true }] });
      gate.resolve(plan());
      expect(await pending).toBe(false);
      expect(env.commit).not.toHaveBeenCalled();
    }
  });
  it("실제 표시 한도를 넘는 먼 선택 합집합은 원본을 삭제하지 않는다", async () => {
    const env = environment([image("a"), image("b")], ["a", "b"]);
    const oversized = plan();
    if (!oversized.ok) throw new Error("병합 계획 누락");
    mergePlan.mockResolvedValueOnce({ ...oversized, asset: { ...oversized.asset, width: 4000, height: 30000 } });
    expect(await env.commands.mergeSelected()).toBe(false);
    expect(env.commit).not.toHaveBeenCalled();
    expect(env.get().elements.map((element) => element.id)).toEqual(["a", "b"]);
  });
});
