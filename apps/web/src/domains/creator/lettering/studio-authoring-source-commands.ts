import { parseStudioProceduralSvgSource, studioProceduralSvgRenderUri, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import { isStudioFramePolygonPoints, parseStudioEditableFrameSource, type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import type { El, FrameEl, ImageEl } from "../studio-element-model";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { isWithinOneCompositeFolder } from "../layer/studio-composite-folders";
import type { StudioEditableFrameBuilder } from "./studio-authoring-insertion";
import type { StudioSmartEditorAsset } from "./studio-smart-editor-insertion";

export interface StudioAuthoringSourceSnapshot {
  readonly pageId: string;
  readonly selectedIds: readonly string[];
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
}
export interface StudioAuthoringSourceCommandInput {
  readonly getSnapshot: () => StudioAuthoringSourceSnapshot;
  readonly captureTicket: () => StudioEditorMutationTicket;
  readonly canApplyMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly canMutate: () => boolean;
  readonly isDrawing: () => boolean;
  readonly commit: (next: El[]) => boolean;
  readonly select: (id: string) => void;
  readonly setError: (message: string | null) => void;
}

// 객체 키 순서와 무관한 전체 지문. 일부 필드만 비교해서 동시 편집을 놓치지 않는다.
function fingerprint(value: unknown, ancestors = new Set<object>()): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== "object" || ancestors.has(value) || ancestors.size > 48) throw new Error("선택한 원본을 안전하게 비교할 수 없어요.");
  ancestors.add(value);
  const serialized = Array.isArray(value)
    ? `[${value.map((item) => fingerprint(item, ancestors)).join(",")}]`
    : `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${fingerprint(Reflect.get(value, key), ancestors)}`).join(",")}}`;
  ancestors.delete(value);
  return serialized;
}
function selectionKey(snapshot: StudioAuthoringSourceSnapshot): string {
  if (snapshot.selectedIds.length === 0 || new Set(snapshot.selectedIds).size !== snapshot.selectedIds.length) {
    throw new Error("현재 선택을 다시 확인해 주세요.");
  }
  return JSON.stringify([...snapshot.selectedIds].sort());
}
const GROUP_FIELDS = new Set(["id", "name", "collapsed", "hidden", "locked", "compositePath"]);
function editable(element: El, snapshot: StudioAuthoringSourceSnapshot): boolean {
  const groups = [...snapshot.groups];
  if (isEffectivelyLocked(element, groups) || isEffectivelyHidden(element, groups) || element.alphaLocked) return false;
  if (!element.groupId) return true;
  const group = snapshot.groups.find((candidate) => candidate.id === element.groupId);
  // 현재 정본 그룹은 배치 변환·중첩을 갖지 않는다. 알 수 없는 부모/변환 계약을 추정하지 않는다.
  return !!group && Object.keys(group).every((key) => GROUP_FIELDS.has(key));
}
function relatedGroups(snapshot: StudioAuthoringSourceSnapshot, ids: ReadonlySet<string>): readonly LayerGroup[] {
  const groupIds = new Set(snapshot.elements.filter((element) => ids.has(element.id)).map((element) => element.groupId));
  return snapshot.groups.filter((group) => groupIds.has(group.id));
}
function selectedElements(snapshot: StudioAuthoringSourceSnapshot): readonly El[] {
  const ids = new Set(snapshot.selectedIds);
  const found = snapshot.elements.filter((element) => ids.has(element.id));
  if (found.length !== ids.size || new Set(snapshot.elements.map((element) => element.id)).size !== snapshot.elements.length) {
    throw new Error("선택한 요소가 없거나 ID가 중복돼 있어요.");
  }
  return found;
}
interface Captured {
  readonly ticket: StudioEditorMutationTicket;
  readonly pageId: string;
  readonly selection: string;
  readonly targets: string;
  readonly groups: string;
}
function capture(input: StudioAuthoringSourceCommandInput, snapshot: StudioAuthoringSourceSnapshot): Captured {
  const targets = selectedElements(snapshot);
  if (targets.some((element) => !editable(element, snapshot))) throw new Error("선택한 요소와 상위 그룹의 잠금·표시 상태를 확인해 주세요.");
  return { ticket: input.captureTicket(), pageId: snapshot.pageId, selection: selectionKey(snapshot),
    targets: fingerprint(targets), groups: fingerprint(relatedGroups(snapshot, new Set(snapshot.selectedIds))) };
}
function current(input: StudioAuthoringSourceCommandInput, captured: Captured): StudioAuthoringSourceSnapshot {
  if (!input.canMutate() || input.isDrawing() || !input.canApplyMutation(captured.ticket)) {
    throw new Error("원고 상태나 편집 권한이 바뀌어 적용하지 않았어요.");
  }
  const snapshot = input.getSnapshot();
  const targets = selectedElements(snapshot);
  if (snapshot.pageId !== captured.pageId || selectionKey(snapshot) !== captured.selection
    || fingerprint(targets) !== captured.targets
    || fingerprint(relatedGroups(snapshot, new Set(snapshot.selectedIds))) !== captured.groups
    || targets.some((element) => !editable(element, snapshot))) {
    throw new Error("선택한 원본이 바뀌어 적용하지 않았어요. 현재 요소에서 다시 시도해 주세요.");
  }
  return snapshot;
}
function frameReplacement(element: Extract<El, { type: "frame" }>, source: StudioEditableFrameSource, buildStudioEditableFrame: StudioEditableFrameBuilder): El {
  const original = parseStudioEditableFrameSource(Reflect.get(element, "editableFrame"));
  if (!original) throw new Error("이 컷에는 재편집할 꼭짓점 원본이 없어요.");
  const before = buildStudioEditableFrame({ id: element.id, source: original });
  const after = buildStudioEditableFrame({ id: element.id, source });
  if (!before.ok || !after.ok) throw new Error(!after.ok ? after.reason : "기존 컷 원본을 읽을 수 없어요.");
  const sx = element.width / before.frame.width, sy = element.height / before.frame.height;
  if (![sx, sy, element.x, element.y].every(Number.isFinite) || sx <= 0 || sy <= 0) throw new Error("컷의 크기와 위치가 올바르지 않아요.");
  const points = after.frame.points?.map((value, index) => value * (index % 2 === 0 ? sx : sy));
  if (!isStudioFramePolygonPoints(points)) throw new Error("컷의 크기가 저장 가능한 범위를 벗어났어요.");
  return { ...element, x: element.x + (after.frame.x - before.frame.x) * sx,
    y: element.y + (after.frame.y - before.frame.y) * sy, width: after.frame.width * sx, height: after.frame.height * sy,
    points, editableFrame: after.source };
}
function checkMergeContext(snapshot: StudioAuthoringSourceSnapshot): void {
  const selected = selectedElements(snapshot);
  if (selected.some((element) => element.type !== "image")) throw new Error("생성 원본이 있는 말풍선 이미지만 선택해 주세요.");
  const ids = new Set(snapshot.selectedIds);
  const indices = snapshot.elements.flatMap((element, index) => ids.has(element.id) ? [index] : []);
  const firstIndex = indices[0], lastIndex = indices.at(-1);
  if (firstIndex === undefined || lastIndex === undefined || lastIndex - firstIndex + 1 !== selected.length) {
    throw new Error("다른 레이어가 사이에 없는 말풍선들을 선택해 주세요. 겹침 순서를 보존해야 해요.");
  }
  if (!isWithinOneCompositeFolder(selected, snapshot.groups)) throw new Error("한 장으로 합쳐 얹는 폴더 안팎의 말풍선은 함께 합칠 수 없어요.");
  if (selected.some((element) => !editable(element, snapshot) || element.clipBelow)
    || snapshot.elements[lastIndex + 1]?.clipBelow) throw new Error("잠금 또는 아래 레이어 클리핑 관계가 있는 말풍선은 병합할 수 없어요.");
  const frames = snapshot.elements.filter((element) => element.type === "frame");
  for (const element of selected) {
    if (!element.noClip && element.frameClipId === undefined && frames.length > 0) {
      throw new Error("자동 컷 클리핑을 쓰는 말풍선은 컷 연결을 명시하거나 클리핑을 해제한 뒤 병합해 주세요.");
    }
    if (element.frameClipId !== undefined && !frames.some((frame) => frame.id === element.frameClipId)) {
      throw new Error("연결된 컷 프레임을 찾을 수 없어요.");
    }
  }
}
function assertRenderableAsset(asset: StudioSmartEditorAsset): void {
  if (![asset.width, asset.height].every(Number.isFinite) || asset.width <= 0 || asset.height <= 0
    || asset.width * asset.height > 64 * 1024 * 1024 || new TextEncoder().encode(asset.svg).byteLength > 256 * 1024) {
    throw new Error("생성한 벡터가 표시 가능한 크기 한도를 넘었어요.");
  }
}

/** React 상태를 보관하지 않는다. 최신 ref를 읽는 Host 입력과 한 번의 기존 commit만 사용한다. */
export function createStudioAuthoringSourceCommands(input: StudioAuthoringSourceCommandInput) {
  const fail = (error: unknown) => {
    input.setError(error instanceof Error ? error.message : "원본 편집을 적용하지 못했어요.");
    return false;
  };
  const ready = () => {
    if (!input.canMutate() || input.isDrawing()) throw new Error("원고 잠금을 확인하고 진행 중인 획을 마친 뒤 편집해 주세요.");
  };
  return {
    async applySource(expected: ImageEl | FrameEl, next: StudioProceduralSvgSource | StudioEditableFrameSource): Promise<boolean> {
      try {
        ready();
        const start = input.getSnapshot();
        const target = start.elements.find((element) => element.id === expected.id);
        if (!target || !start.selectedIds.includes(expected.id) || fingerprint(target) !== fingerprint(expected)) {
          throw new Error("편집을 시작한 원본이 바뀌었어요. 현재 요소에서 다시 열어 주세요.");
        }
        const captured = capture(input, start);
        let replacement: El;
        if (target.type === "image") {
          const original = parseStudioProceduralSvgSource(Reflect.get(target, "proceduralSvg"));
          const source = parseStudioProceduralSvgSource(next);
          if (!source || !original || source.kind !== original.kind) throw new Error("이 이미지의 편집 원본을 확인할 수 없어요.");
          const { buildStudioProceduralSvgAsset } = await import("./studio-procedural-svg-render");
          current(input, captured);
          const asset = await buildStudioProceduralSvgAsset(source);
          assertRenderableAsset(asset);
          replacement = { ...target, src: studioProceduralSvgRenderUri(source), proceduralSvg: source };
        } else if (target.type === "frame") {
          const source = parseStudioEditableFrameSource(next);
          if (!source) throw new Error("컷 꼭짓점과 모서리 원본이 올바르지 않아요.");
          const { buildStudioEditableFrame } = await import("./studio-editable-frame-builder");
          current(input, captured);
          replacement = await Promise.resolve(frameReplacement(target, source, buildStudioEditableFrame));
        } else throw new Error("이 요소에는 편집 가능한 벡터 원본이 없어요.");
        const latest = current(input, captured);
        if (!input.commit(latest.elements.map((element) => element.id === expected.id ? replacement : element))) {
          throw new Error("원고 명령이 거절되어 원본을 적용하지 않았어요.");
        }
        input.select(expected.id);
        input.setError(null);
        return true;
      } catch (error) { return fail(error); }
    },
    async mergeSelected(): Promise<boolean> {
      try {
        ready();
        const start = input.getSnapshot();
        checkMergeContext(start);
        const captured = capture(input, start);
        const { planStudioSelectedProceduralBubbleMerge } = await import("./studio-procedural-svg-selection");
        const loaded = current(input, captured);
        checkMergeContext(loaded);
        const planned = await planStudioSelectedProceduralBubbleMerge(selectedElements(start));
        if (!planned.ok) throw new Error(planned.reason);
        assertRenderableAsset(planned.asset);
        const latest = current(input, captured);
        checkMergeContext(latest);
        const survivor = latest.elements.find((element) => element.id === planned.survivorId);
        const source = parseStudioProceduralSvgSource(planned.asset.proceduralSvg);
        if (!survivor || survivor.type !== "image" || !source || source.kind !== "merged-bubble") throw new Error("병합한 원본이 올바르지 않아요.");
        const remove = new Set(planned.removedIds);
        const next = latest.elements.flatMap((element) => remove.has(element.id) ? [] : [element.id === survivor.id
          ? { ...survivor, ...planned.placement, src: studioProceduralSvgRenderUri(source), proceduralSvg: source } : element]);
        if (!input.commit(next)) throw new Error("원고 명령이 거절되어 말풍선을 병합하지 않았어요.");
        input.select(survivor.id);
        input.setError(null);
        return true;
      } catch (error) { return fail(error); }
    },
  };
}
