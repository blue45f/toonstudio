import { compareCodeUnitStrings } from "@/shared/lib/compare-code-unit-strings";

import { useCharacterShaperMaterialSettings } from "../sculpt-workspace/character-sculpt-session-settings";
import { saveStudioCharacterPreview } from "../sculpt-workspace/studio-character-asset-library";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { captureCharacterThumbnail, isThumbnailSubjectVisible } from "./character-thumbnail-capture";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { ToonMaterialSettings } from "../sculpt-workspace/character-toon-material-uniforms";
import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

interface CharacterRuntimeThumbnailRecord {
  readonly documentId?: string;
  readonly modelId: string;
  readonly signature: string;
  readonly source: number | null;
  readonly entryIds: ReadonlySet<string>;
  readonly blob: Blob;
  readonly visualIdentity?: string;
}

interface CharacterRuntimeThumbnailState {
  readonly activeModelId: string | null;
  readonly activeSignature: string | null;
  readonly activeSource: number | null;
  readonly owner: object | null;
  readonly records: readonly CharacterRuntimeThumbnailRecord[];
  readonly url: string | null;
  readonly revision: number;
}

const listeners = new Set<() => void>();
// 모델과 펜선·헤어 원본은 캐시가 붙들지 않는다. 번호만 PNG의 식별자에 남긴다.
const sourceIdentities = new WeakMap<object, number>();
let nextIdentity = 0;
let state: CharacterRuntimeThumbnailState = Object.freeze({ activeModelId: null, activeSignature: null, activeSource: null, owner: null, records: [], url: null, revision: 0 });

function sourceIdentity(source: unknown): number | null {
  if (source === null || typeof source !== "object") return null;
  let identity = sourceIdentities.get(source);
  if (!identity) {
    identity = ++nextIdentity;
    sourceIdentities.set(source, identity);
  }
  return identity;
}

function publish(next: CharacterRuntimeThumbnailState): void {
  state = Object.freeze(next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setActiveAppearance(owner: object, modelId: string | null, signature: string | null, source: number | null): void {
  if (state.owner === owner && state.activeModelId === modelId
    && state.activeSignature === signature && state.activeSource === source) return;
  publish({ ...state, owner, activeModelId: modelId, activeSignature: signature, activeSource: source, revision: state.revision + 1 });
}

interface ThumbnailSubject {
  readonly documentId?: string;
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  /** 불러오거나 그리는 중이면 저장용 미리보기를 갱신하지 않는다. */
  readonly readDrawing?: () => CharacterDocumentV3 | null;
}

function appearanceSignature(
  { h, binding, documentId, readDrawing, shaperMaterial }: ThumbnailSubject & { readonly shaperMaterial: ToonMaterialSettings },
  fullState = typeof h.captureFullState === "function" ? h.captureFullState() : h.avatarForgeState,
): string | null {
  const drawing = readDrawing?.();
  if (drawing === null || !captureAllowed(h, binding)) return null;
  // 작성기가 보존한 불변 섹션을 비교한다. 획·가닥의 모든 좌표를 매 프레임 직렬화하지 않는다.
  return JSON.stringify({
    documentId, shaperMaterial,
    ink: sourceIdentity(drawing?.surfaceInk),
    hair: sourceIdentity(drawing?.groom),
    strokes: sourceIdentity(drawing?.geometryStrokes),
    materials: sourceIdentity(drawing?.look.materialOverrides),
    recipe: binding.recipe,
    snapshot: binding.snapshot,
    fullState,
    transparent: Boolean(h.transparentBackground),
    mannequin: Boolean(h.mannequinMode),
    rigJointProfile: h.rigJointProfile,
    fullBodyIkEnabled: h.fullBodyIkEnabled,
    footPlantEnabled: h.footPlantEnabled,
    rigFloorHeight: h.rigFloorHeight,
    paintRevision: h.texturePaintRuntimeRef?.current?.getContentRevision(),
  });
}

function captureAllowed(h: StudioVrmPoserHost, binding: CharacterShaperBinding): boolean {
  return h.status === "ready" && !binding.previewEntryId && !binding.compareActive && !binding.busyReason
    && !h.isCapturing && !h.isThumbnailCapturing && !h.isSharingPose && !h.texturePaintStrokeActive
    && !h.persistentIkReconciling && !h.jointHandleInteracting && !h.isViewportHandIkDragging;
}

function revoke(url: string): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
}

// 8장 안에서 최근에 본 외형을 앞으로 옮긴다. 객체 URL은 보이는 한 장만 유지한다.
function recordThumbnail(record: CharacterRuntimeThumbnailRecord): void {
  const url = URL.createObjectURL(record.blob);
  if (state.url && state.url !== url) revoke(state.url);
  const records = [record, ...state.records.filter(item => item !== record)].slice(0, 8);
  publish({ ...state, records, url, revision: state.revision + 1 });
}

function selectedEntryIds(recipe: CharacterShaperBinding["recipe"]): readonly string[] {
  const ids = new Set<string>();
  for (const value of Object.values(recipe.slots)) {
    if (typeof value === "string" && value.length > 0) ids.add(value);
    else if (Array.isArray(value)) {
      for (const item of value) if (typeof item === "string" && item.length > 0) ids.add(item);
    }
  }
  return Object.freeze([...ids].sort(compareCodeUnitStrings));
}

function thumbnailFor(entryId: string): string | null {
  const modelId = state.activeModelId;
  if (!modelId) return null;
  const record = state.records[0];
  return record?.modelId === modelId && record.signature === state.activeSignature && record.source === state.activeSource
    && record.entryIds.has(entryId) ? state.url : null;
}

export function useCharacterRuntimeThumbnail(entryId: string): string | null {
  return useSyncExternalStore(subscribe, () => thumbnailFor(entryId), () => null);
}

export function clearCharacterRuntimeThumbnails(): void {
  if (state.url) revoke(state.url);
  publish({ activeModelId: null, activeSignature: null, activeSource: null, owner: null, records: [], url: null, revision: state.revision + 1 });
}

export function CharacterRuntimeThumbnailRecorder(props: ThumbnailSubject) {
  const { h, binding, documentId } = props;
  const { shaperMaterial } = useCharacterShaperMaterialSettings();
  const subject = { ...props, shaperMaterial };
  const ownerRef = useRef({});
  const liveRef = useRef(subject);
  const modelId = typeof h.activeModelId === "string" ? h.activeModelId : null;
  const capture = h.captureRef?.current;
  const source = sourceIdentity(h.vrm ?? capture?.scene);
  // 같은 렌더의 출력 스냅숏만 공유한다. 아래 비동기 완료 검사는 편집 중 바뀐 값까지 다시 읽는다.
  const signature = appearanceSignature(subject, h.captureRenderState);
  const owner = ownerRef.current;

  useLayoutEffect(() => {
    liveRef.current = subject;
    setActiveAppearance(owner, modelId, signature, source);
  });
  useLayoutEffect(() => () => {
    if (state.owner === owner) {
      publish({ ...state, owner: null, activeModelId: null, activeSignature: null, activeSource: null, revision: state.revision + 1 });
    }
  }, [owner]);

  useEffect(() => {
    const ids = selectedEntryIds(binding.recipe);
    if (!modelId || signature === null || (!documentId && ids.length === 0)) return;
    if (!capture?.gl || !capture.scene || !capture.camera) return;
    const visualIdentity = liveRef.current.h.captureVisualAuthorityRef?.current?.identity;
    const cached = state.records.find(record => record.modelId === modelId && record.source === source
      && record.documentId === documentId && record.signature === signature && record.visualIdentity === visualIdentity);
    if (cached && cached === state.records[0]) return;
    // captureRef.current is mutable; retain the identities that produced these pixels.
    const { gl, scene, camera } = capture;
    const controller = new AbortController();
    const isCurrent = () => {
      const live = liveRef.current;
      const currentCapture = live.h.captureRef?.current;
      return !controller.signal.aborted && state.owner === owner && live.documentId === documentId
        && live.h.activeModelId === modelId && sourceIdentity(live.h.vrm ?? currentCapture?.scene) === source
        && currentCapture?.gl === gl && currentCapture?.scene === scene
        && currentCapture?.camera === camera && appearanceSignature(live) === signature;
    };
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          if (!isCurrent()) return;
          const host = liveRef.current.h;
          if (host.captureVisualAuthorityRef?.current?.identity !== visualIdentity) return;
          const stillCurrent = () => isCurrent() && liveRef.current.h.captureVisualAuthorityRef?.current?.identity === visualIdentity;
          if (cached && (!host.vrm?.scene || !isThumbnailSubjectVisible(host.vrm.scene, scene))) return;
          const blob = cached?.blob ?? await captureCharacterThumbnail({ gl, scene, camera }, host, "thumbnail", controller.signal);
          if (!blob || !stillCurrent() || typeof URL.createObjectURL !== "function") return;
          recordThumbnail(cached ?? Object.freeze({
            documentId, modelId, signature, source, visualIdentity, entryIds: new Set(ids), blob,
          }));
          if (documentId) await saveStudioCharacterPreview(documentId, blob, stillCurrent);
        } catch {
          // Failed or superseded captures retain the clearly labelled diagram fallback.
        }
      })();
    }, cached ? 0 : 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [binding.recipe, capture, documentId, modelId, owner, signature, source]);

  return null;
}
