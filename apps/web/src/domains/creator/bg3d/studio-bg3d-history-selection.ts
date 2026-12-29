import type { StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";

type LinkedActor = { readonly elementId: string; readonly runtimeKey: string };
type Selection = {
  readonly ids: readonly string[];
  readonly actor?: LinkedActor;
};
type Edit = { readonly before: Selection; readonly after: Selection; keepSelectionOnRedo?: boolean };

// 선택은 명령 직후의 이력에만 붙인다. 장면 해시와 원고에서는 제외하고 이력이 사라지면 함께 해제한다.
const edits = new WeakMap<StudioBg3dHistorySnapshot, Edit>();

export function rememberHistorySelection(
  snapshot: StudioBg3dHistorySnapshot,
  host: Pick<StudioBg3dEditorHostBag, "selectedIds" | "effectiveSelectedSharedCharacter">,
  next?: ReadonlySet<string>,
) {
  if (!next || !host.selectedIds) return;
  const actor = !host.selectedIds.size && host.effectiveSelectedSharedCharacter;
  edits.set(snapshot, {
    before: { ids: [...host.selectedIds], ...(actor && { actor: { elementId: actor.elementId, runtimeKey: actor.runtimeKey } }) },
    after: { ids: [...next] },
  });
}

/** 같은 명령의 스냅샷 복제와 카메라 기준점 교체에만 사용한다. */
export function copyHistorySelection(
  source: Readonly<StudioBg3dHistorySnapshot> | undefined,
  snapshot: StudioBg3dHistorySnapshot,
) {
  const edit = source && edits.get(source);
  if (edit && source !== snapshot) edits.set(snapshot, edit);
  return snapshot;
}

function sameActor(a?: LinkedActor | null, b?: LinkedActor | null) {
  return a?.elementId === b?.elementId && a?.runtimeKey === b?.runtimeKey;
}

function sameIds(selected: ReadonlySet<string>, ids: readonly string[]) {
  return selected.size === ids.length && ids.every(id => selected.has(id));
}

export function restoreHistorySelection(
  host: Pick<StudioBg3dEditorHostBag, "historyRef" | "historyIndexRef" | "selectedIds" | "setSelectedIds"
    | "effectiveSelectedSharedCharacter" | "sharedCharacters" | "setSelectedSharedCharacterElementId">,
  direction: "undo" | "redo",
  restored: StudioBg3dHistorySnapshot,
) {
  const current = host.selectedIds;
  if (!current || !host.setSelectedIds) return;
  // 커서가 이미 이동했으므로 실행 취소 때에는 바로 다음 칸이 방금 되돌린 명령이다.
  const index = host.historyIndexRef.current + (direction === "undo" ? 1 : 0);
  const command = host.historyRef.current[index];
  const edit = command && edits.get(command);
  if (!edit) return;
  const actor = host.effectiveSelectedSharedCharacter;
  const existing = new Set([...restored.primitives, ...restored.customModels].map(item => item.id));
  const remaining = [...current].filter(id => existing.has(id));
  const from = direction === "undo" ? edit.after : edit.before;
  const to = direction === "undo" ? edit.before : edit.after;
  // 이후에 직접 고른 물체나 원고 인물은 유지한다. 여러 개 중 일부만 사라지면 남은 선택을 지킨다.
  const keep = !sameActor(actor, from.actor)
    || (!sameIds(current, from.ids) && (!current.size || remaining.length > 0));
  // 이전과 같은 대상을 다시 고르거나 빈 선택으로 돌아온 경우에도 다음 실행이 선택을 가로채지 않는다.
  if (direction === "undo") edit.keepSelectionOnRedo = keep;
  if (keep || edit.keepSelectionOnRedo) {
    if (remaining.length !== current.size) host.setSelectedIds(new Set(remaining));
    return;
  }
  const target = to.ids.filter(id => existing.has(id));
  if (!sameIds(current, target)) host.setSelectedIds(new Set(target));
  if (to.actor && host.sharedCharacters?.some(item => sameActor(item, to.actor))) {
    host.setSelectedSharedCharacterElementId(to.actor.elementId);
  } else if (actor) {
    host.setSelectedSharedCharacterElementId(null);
  }
}
