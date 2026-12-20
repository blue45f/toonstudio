"use no memo";
// 정본 ref와 캐시 ref의 동일성은 현재 revision을 뜻하지 않는다. 콜백은 항상 최신 authority를 읽는다.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { collectStudioBg3dMaterialSelection, studioBg3dMaterialTargetKey, type StudioBg3dMaterialAction,
  type StudioBg3dMaterialRow, type StudioBg3dMaterialTarget, type StudioBg3dMaterialSources } from "./studio-bg3d-material-editing-plan";
import { commitStudioBg3dMaterialEdit, readStudioBg3dMaterialEditorScene, type StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { readStudioBg3dMaterialImageFile } from "./studio-bg3d-material-images";
import { readStudioBg3dMaterialSurfaceHit, type StudioBg3dMaterialSurfaceHit } from "./studio-bg3d-material-slots";
import { useStudioBg3dMaterialRendering, type StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import { useStudioBg3dPersonalMaterials, type StudioBg3dPersonalMaterials } from "./useStudioBg3dPersonalMaterials";
import type { StudioBg3dMaterialLibraryRuntime } from "./studio-bg3d-material-library-runtime";

export type StudioBg3dMaterialPickMode = "none" | "extract" | "paint";
export interface StudioBg3dMaterialEditor {
  readonly revision: number;
  readonly rows: readonly StudioBg3dMaterialRow[];
  readonly selected: StudioBg3dMaterialRow | null;
  readonly sharedSurfaceCount: number;
  readonly sharedObjectCount: number;
  readonly mode: StudioBg3dMaterialPickMode;
  readonly canPaint: boolean;
  readonly disabled: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly receipt: string | null;
  readonly rendering: StudioBg3dMaterialRendering;
  readonly personalLibrary?: StudioBg3dPersonalMaterials | null;
  select(key: string): void;
  setMode(mode: StudioBg3dMaterialPickMode): void;
  extractSelected(): void;
  paintSelection(): void;
  makeUnique(): void;
  apply(definition: StudioBg3dMaterialDefinition, imageFile?: File): Promise<boolean>;
  pickSurface(nodeId: string, hit: StudioBg3dMaterialSurfaceHit): boolean;
}
const EMPTY_SOURCES: StudioBg3dMaterialSources = new Map();
const EMPTY_HASHES: ReadonlyMap<string, string> = new Map();
function message(error: unknown): string { return error instanceof Error ? error.message : "재질 변경을 적용하지 못했어요."; }

function sameEntries<T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>) {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

type MaterialInputs = Pick<StudioBg3dMaterialRendering, "editing" | "sources" | "attachmentHashes">
  & Pick<StudioBg3dMaterialEditorContext, "sessionKey" | "materialBackend">;

function useEditorRendering({ editing, sources, attachmentHashes, sessionKey, materialBackend }: MaterialInputs) {
  const committed = useRef<MaterialInputs | null>(null);
  const inputs = useMemo(() => {
    // 카메라 저장도 문서와 두 Map을 다시 만든다. 원본은 해시와 실제 객체를 모두 비교한다.
    const last = committed.current;
    const previous = last?.sessionKey === sessionKey && last.materialBackend === materialBackend ? last : null;
    const sameEditing = previous && jsonStructuresEqual(previous.editing, editing);
    const sameSources = previous && sameEntries(previous.sources, sources);
    const sameHashes = previous && sameEntries(previous.attachmentHashes, attachmentHashes);
    if (previous && sameEditing && sameSources && sameHashes) return previous;
    return {
      sessionKey, materialBackend,
      // 실행 취소로 같은 문서 객체가 돌아와도 이미 해제한 이미지의 소유자를 다시 쓰지 않는다.
      editing: previous && sameEditing ? previous.editing : editing && { ...editing },
      sources: previous && sameSources ? previous.sources : sources,
      attachmentHashes: previous && sameHashes ? previous.attachmentHashes : attachmentHashes,
    };
  }, [editing, sources, attachmentHashes, sessionKey, materialBackend]);
  useLayoutEffect(() => { committed.current = inputs; }, [inputs]);
  return useStudioBg3dMaterialRendering(inputs.editing, inputs.sources, inputs.attachmentHashes);
}

export function useStudioBg3dMaterialEditor(context: StudioBg3dMaterialEditorContext, libraryRuntime?: StudioBg3dMaterialLibraryRuntime): StudioBg3dMaterialEditor {
  const current = useRef(context); current.current = context;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ session: string; mode: StudioBg3dMaterialPickMode }>({ session: context.sessionKey, mode: "none" });
  const mode = picker.session === context.sessionKey ? picker.mode : "none";
  const setMode = (next: StudioBg3dMaterialPickMode) => setPicker({ session: current.current.sessionKey, mode: next });
  const [clipboard, setClipboard] = useState<{ session: string; definition: StudioBg3dMaterialDefinition } | null>(null);
  const [busy, setBusy] = useState(false), busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null), [receipt, setReceipt] = useState<string | null>(null);
  const live = context.live.current;
  const { cache, attachments, materialBackend, cacheRevision, sessionKey } = context;
  const inspected = useMemo(() => {
    // Map 자체가 같아도 원본 준비 revision이 바뀌면 캐시 내용을 다시 읽는다.
    void cacheRevision; void sessionKey;
    try { return { scene: readStudioBg3dMaterialEditorScene({ live: { current: live }, cache, attachments, materialBackend }), error: null }; }
    catch (cause) { return { scene: null, error: message(cause) }; }
  }, [live, cache, attachments, materialBackend, cacheRevision, sessionKey]);
  const scene = inspected.scene;
  const rendering = useEditorRendering({ editing: live.document.materialEditing, sessionKey, materialBackend,
    sources: scene?.sources ?? EMPTY_SOURCES, attachmentHashes: scene?.attachmentHashes ?? EMPTY_HASHES });
  const selection = scene ? collectStudioBg3dMaterialSelection(scene.document, context.selectedIds) : context.selectedIds;
  const rows = scene?.rows.filter((row) => selection.has(row.nodeId)) ?? [];
  const selected = rows.find((row) => row.key === selectedKey) ?? rows[0] ?? null;
  const shared = selected ? scene?.rows.filter((row) => row.definition.id === selected.definition.id) ?? [] : [];
  const unavailable = busy || !context.ready || !scene || scene.missingSources || rendering.status === "pending";
  const personalLibrary = useStudioBg3dPersonalMaterials({ context, runtime: libraryRuntime, selected, disabled: unavailable, isEditorBusy: () => busyRef.current });
  const disabled = unavailable || personalLibrary?.busy === true;
  const canPaint = clipboard?.session === context.sessionKey && clipboard !== null;
  const run = (action: StudioBg3dMaterialAction, revision = current.current.live.current.revision, session = current.current.sessionKey) => {
    try {
      if (busyRef.current || personalLibrary?.isBusy()) throw new Error("재질 원본을 준비하는 중이에요.");
      commitStudioBg3dMaterialEdit(current.current, action, revision, session);
      setError(null); setReceipt(action.type === "unique" ? "선택한 표면만 별도 재질로 바꿨어요." : "재질을 적용했어요. 실행 취소로 되돌릴 수 있어요.");
      return true;
    } catch (cause) { setError(message(cause)); setReceipt(null); return false; }
  };
  const select = (key: string) => { setSelectedKey(key); setError(null); setReceipt(null); };
  const extract = (row: StudioBg3dMaterialRow) => {
    if (!row.editable) { setError("이 재질은 아직 추출과 칠하기를 지원하지 않아요."); return; }
    setClipboard({ session: current.current.sessionKey, definition: row.definition });
    select(row.key); setMode("none"); setReceipt("재질을 추출했어요. 칠하기를 누른 뒤 대상 표면을 선택하세요.");
  };
  return {
    revision: live.revision, rows, selected, sharedSurfaceCount: shared.length, sharedObjectCount: new Set(shared.map((row) => row.nodeId)).size,
    mode, canPaint, disabled, busy, error: error ?? inspected.error ?? (rendering.status === "failed" ? "저장한 재질 이미지를 불러오지 못했어요." : null), receipt, rendering, personalLibrary,
    select,
    setMode(next) { if (disabled || (next === "paint" && !canPaint)) return; setMode(next); setError(null); },
    extractSelected() { if (!disabled && selected) extract(selected); },
    paintSelection() { if (!disabled && canPaint && clipboard) run({ type: "paint-selection",
      nodeIds: [...current.current.selectedIds], material: clipboard.definition }); },
    makeUnique() { if (!disabled && selected) run({ type: "unique", target: selected }); },
    async apply(definition, imageFile) {
      if (disabled || !selected || busyRef.current) return false;
      const target: StudioBg3dMaterialTarget = { nodeId: selected.nodeId, surfaceId: selected.surfaceId };
      const revision = current.current.live.current.revision, session = current.current.sessionKey;
      const selectionKey = JSON.stringify([...current.current.selectedIds].sort());
      let next = definition;
      if (imageFile) {
        busyRef.current = true; setBusy(true); setError(null);
        try { next = { ...definition, image: await readStudioBg3dMaterialImageFile(imageFile) }; }
        catch (cause) { setError(message(cause)); return false; }
        finally { busyRef.current = false; setBusy(false); }
      }
      if (selectionKey !== JSON.stringify([...current.current.selectedIds].sort())) {
        setError("이미지를 준비하는 동안 선택이 바뀌어 변경하지 않았어요."); return false;
      }
      return run({ type: "edit", target, definition: next }, revision, session);
    },
    pickSurface(nodeId, hit) {
      if (mode === "none" || !current.current.ready) return false;
      if (disabled || current.current.isBlocked() || !current.current.isCurrent()) return true;
      const surfaceId = readStudioBg3dMaterialSurfaceHit(nodeId, hit);
      const row = surfaceId ? scene?.rows.find((candidate) => candidate.key === studioBg3dMaterialTargetKey({ nodeId, surfaceId })) : null;
      if (!row) { setError("모델의 편집 가능한 표면을 직접 선택해 주세요."); return true; }
      if (mode === "extract") { extract(row); current.current.selectEntity(row.nodeId); }
      else if (clipboard && canPaint) run({ type: "paint", target: row, material: clipboard.definition });
      return true;
    },
  };
}
