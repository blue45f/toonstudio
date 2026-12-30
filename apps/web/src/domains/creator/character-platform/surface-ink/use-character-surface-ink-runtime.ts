import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Mesh } from "three";
import { useApp } from "@/shared/lib/store";

import {
  createEmptyCharacterSurfaceInkDocument,
  removeCharacterSurfaceInkStroke,
  validateCharacterSurfaceInkDocument,
} from "../../contracts/character-document/character-surface-ink";

import { applyCharacterSurfaceInkBrushStyle } from "./character-surface-ink-brush-styles";
import { characterSurfaceInkBvhLoader } from "./character-surface-ink-bvh";
import {
  characterSurfaceInkLayerEditBlock,
  characterSurfaceInkLayerViews,
  resolveCharacterSurfaceInkActiveLayer,
} from "./character-surface-ink-layers";
import { characterSurfaceInkNotices as notices } from "./character-surface-ink-notices";
import { characterSurfaceInkMeshOutlineColor, characterSurfaceInkSessionOutlineColor } from "./character-surface-ink-outline-color";
import { CHARACTER_INK_DEFAULT_PRESSURE_MODE } from "./character-surface-ink-pressure";
import {
  isCurrentInkSession,
  loadCharacterSurfaceInkDocument,
  parseCharacterSurfaceInkDocument,
  saveCharacterSurfaceInkDocument,
} from "./character-surface-ink-storage";
import {
  disposeCharacterSurfaceInkGroup,
  rebuildCharacterSurfaceInkGroup,
  reconcileCharacterSurfaceInkTopology,
  recolorCharacterSurfaceInkGroup,
  upgradeReconciledPresetInk,
} from "./character-surface-ink-three-mesh";
import { useCharacterSurfaceInkCanvasInput } from "./use-character-surface-ink-canvas-input";
import { useCharacterSurfaceInkLayerActions } from "./use-character-surface-ink-layer-actions";

import type { CharacterSurfaceInkBrushStyleId } from "./character-surface-ink-brush-styles";
import type { CharacterSurfaceInkEraseMode } from "./character-surface-ink-erase";
import type { CharacterSurfaceInkLayerView } from "./character-surface-ink-layers";
import type { CharacterSurfaceInkOutlineSettings } from "./character-surface-ink-outline-color";
import type { CharacterInkPressureMode } from "./character-surface-ink-pressure";
import type { CharacterSurfaceInkCanvasInputOptions, CharacterSurfaceInkCanvasTools, CharacterSurfaceInkTool } from "./use-character-surface-ink-canvas-input";
import type { CharacterSurfaceInkLayerActions } from "./use-character-surface-ink-layer-actions";
import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { Group, Object3D } from "three";

export type { CharacterSurfaceInkTool } from "./use-character-surface-ink-canvas-input";

/** 지우개 크기(화면 px) 범위와 기본값. */
export const CHARACTER_SURFACE_INK_ERASE_RADIUS_RANGE = Object.freeze({ min: 4, max: 48, initial: 14 });

/** 붓 모양이 정하는 굵기 · 테이퍼 값. 슬라이더로 이 값을 직접 바꾸면 붓 모양 선택을 푼다(색은 그대로 둔다). */
const BRUSH_SHAPE_KEYS: readonly (keyof CharacterSurfaceInkStyle)[] = Object.freeze([
  "baseWidth", "taperStart", "taperEnd", "pressureWidth", "opacity", "surfaceOffset",
]);

const DEFAULT_STYLE: CharacterSurfaceInkStyle = Object.freeze({
  color: "#171717",
  widthMode: "surface",
  baseWidth: 0.008,
  opacity: 1,
  taperStart: 0.08,
  taperEnd: 0.12,
  pressureWidth: 0.65,
  pressureOpacity: 0,
  smoothing: 0.35,
  surfaceOffset: 0.0008,
  cap: "round",
  join: "round",
  frontFacesOnly: true,
});

export interface CharacterSurfaceInkRuntimeState extends CharacterSurfaceInkLayerActions {
  readonly active: boolean;
  readonly setActive: (active: boolean) => void;
  /** 지금 펜선을 편집할 수 있는지(저장된 펜선을 읽었고 미리보기 중이 아님). */
  readonly editable: boolean;
  readonly document: CharacterSurfaceInkDocument;
  readonly style: CharacterSurfaceInkStyle;
  readonly setStyle: (patch: Partial<CharacterSurfaceInkStyle>) => void;
  readonly strokeCount: number;
  readonly inProgress: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly removeStroke: (strokeId: string) => void;
  readonly exportJson: () => string;
  readonly importJson: (value: string) => boolean;
  readonly notice: string | null;
  readonly tool: CharacterSurfaceInkTool;
  readonly setTool: (tool: CharacterSurfaceInkTool) => void;
  readonly eraseMode: CharacterSurfaceInkEraseMode;
  readonly setEraseMode: (mode: CharacterSurfaceInkEraseMode) => void;
  readonly eraseRadiusPx: number;
  readonly setEraseRadiusPx: (radius: number) => void;
  readonly symmetry: boolean;
  readonly setSymmetry: (symmetry: boolean) => void;
  readonly brushStyleId: CharacterSurfaceInkBrushStyleId | null;
  readonly selectBrushStyle: (id: CharacterSurfaceInkBrushStyleId) => void;
  readonly pressureMode: CharacterInkPressureMode;
  readonly setPressureMode: (mode: CharacterInkPressureMode) => void;
  /** 「외곽선 색 따라가기」 획이 지금 쓰는 색(세션 외곽선 → 모델 외곽선 → 고른 색). */
  readonly outlineColor: string;
  /** 패널 목록(위가 먼저). */
  readonly layers: readonly CharacterSurfaceInkLayerView[];
  /** 새 획 · 지우개 · 비우기가 쓰는 레이어. 문서가 바뀔 때마다 다시 정한다. */
  readonly activeLayerId: string;
}

/** 모델의 첫 MToon 외곽선 색. 세션 외곽선 색이 없을 때 「외곽선 색 따라가기」 견본에 쓴다. */
function modelOutlineColor(modelRoot: Object3D | null): string | null {
  let color: string | null = null;
  modelRoot?.traverse((object) => {
    if (color === null && object instanceof Mesh && object.userData.toonstudioSurfaceInk !== true) {
      color = characterSurfaceInkMeshOutlineColor(object);
    }
  });
  return color;
}

function clampEraseRadius(radius: number): number {
  const { min, max, initial } = CHARACTER_SURFACE_INK_ERASE_RADIUS_RANGE;
  return Number.isFinite(radius) ? Math.min(max, Math.max(min, Math.round(radius))) : initial;
}

function nonEmptyInkKey(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function useCharacterSurfaceInkRuntime({
  h,
  modelKey,
  storageKey,
  documentId,
  revisionKey,
  authoringDocument,
  readAuthoringSnapshot,
  authoringReady = true,
  authoringEditable = true,
  onDocumentChange,
  authoringUndo,
  authoringRedo,
  authoringCanUndo = false,
  authoringCanRedo = false,
  onPresetInkReconciled,
  outline = null,
}: {
  readonly h: StudioVrmPoserHost;
  readonly modelKey: string;
  readonly storageKey?: string;
  readonly documentId?: string;
  readonly revisionKey: string;
  readonly authoringDocument?: CharacterSurfaceInkDocument;
  readonly readAuthoringSnapshot?: CharacterSurfaceInkCanvasInputOptions["readAuthoringSnapshot"];
  readonly authoringReady?: boolean;
  readonly authoringEditable?: boolean;
  readonly onDocumentChange?: (document: CharacterSurfaceInkDocument) => boolean | void;
  readonly onPresetInkReconciled?: (document: CharacterSurfaceInkDocument) => void;
  readonly authoringUndo?: () => void;
  readonly authoringRedo?: () => void;
  readonly authoringCanUndo?: boolean;
  readonly authoringCanRedo?: boolean;
  /** 세션 외곽선 색 설정(`ToonMaterialSettings` 의 일부). 「외곽선 색 따라가기」 획의 색을 정한다. */
  readonly outline?: CharacterSurfaceInkOutlineSettings | null;
}): CharacterSurfaceInkRuntimeState {
  const [activeState, setActiveState] = useState(false);
  const [emptyDocument] = useState(() => createEmptyCharacterSurfaceInkDocument());
  const [localDocument, setDocument] = useState<CharacterSurfaceInkDocument>(emptyDocument);
  const controlled = authoringDocument !== undefined;
  const inkStorageKey = nonEmptyInkKey(storageKey) ?? nonEmptyInkKey(documentId) ?? modelKey;
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const session = useMemo(() => ({ userId, authGeneration, inkStorageKey, controlled }),
    [userId, authGeneration, inkStorageKey, controlled]);
  const currentSession = useRef<typeof session | null>(null);
  useLayoutEffect(() => {
    currentSession.current = session;
    return () => { currentSession.current = null; };
  }, [session]);
  const isCurrent = useCallback(() => currentSession.current === session && isCurrentInkSession(session), [session]);
  const [loadedSession, setLoadedSession] = useState<typeof session | null>(null);
  const ready = controlled ? authoringReady : loadedSession === session;
  // 계정이나 문서가 바뀐 첫 렌더에서도 이전 펜선과 실행 취소 이력을 내보내지 않는다.
  const document = ready ? authoringDocument ?? localDocument : emptyDocument;
  const active = activeState && ready;
  const strokeCount = useMemo(() => document.layers.reduce((total, layer) => total + layer.strokes.length, 0), [document]);
  const hasInk = strokeCount > 0;
  // 편집 잠금은 입력만 막는다. 미리보기 종료 때 재투영을 기다리던 획이 있으면 다시 확인한다.
  const needsReprojection = useMemo(() => document.layers.some((layer) =>
    layer.strokes.some((stroke) => stroke.status !== "valid")), [document]);
  const canUpgradeInk = controlled && authoringEditable && needsReprojection;
  const [style, setStyleState] = useState<CharacterSurfaceInkStyle>(DEFAULT_STYLE);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [tool, setToolState] = useState<CharacterSurfaceInkTool>("pen");
  const [eraseMode, setEraseMode] = useState<CharacterSurfaceInkEraseMode>("stroke");
  const [eraseRadiusPx, setEraseRadiusState] = useState<number>(CHARACTER_SURFACE_INK_ERASE_RADIUS_RANGE.initial);
  const [symmetry, setSymmetryState] = useState(false);
  const [brushStyleId, setBrushStyleId] = useState<CharacterSurfaceInkBrushStyleId | null>(null);
  const [pressureMode, setPressureMode] = useState<CharacterInkPressureMode>(CHARACTER_INK_DEFAULT_PRESSURE_MODE);
  const [preferredLayerId, setPreferredLayerId] = useState<string | null>(null);
  const [modelOutline, setModelOutline] = useState<string | null>(null);
  const historyRef = useRef<{ past: CharacterSurfaceInkDocument[]; future: CharacterSurfaceInkDocument[] }>({ past: [], future: [] });
  const documentRef = useRef(document);
  const styleRef = useRef(style);
  const onDocumentChangeRef = useRef(onDocumentChange);
  const onPresetInkReconciledRef = useRef(onPresetInkReconciled);
  const outlineRef = useRef(outline);
  const inkGroupRef = useRef<Group | null>(null);
  const activeLayerId = resolveCharacterSurfaceInkActiveLayer(document, preferredLayerId);
  const toolsRef = useRef<CharacterSurfaceInkCanvasTools>({ tool, eraseMode, eraseRadiusPx, symmetry, pressureMode, layerId: activeLayerId });
  const outlineColorHex = outline?.outlineColorHex ?? null;
  const outlineShaderMode = outline?.shaderMode ?? null;
  const sessionOutline = characterSurfaceInkSessionOutlineColor(outline);
  const needsModelOutline = !sessionOutline && (hasInk || style.colorSource === "outline");

  const editable = ready && (!controlled || authoringEditable);
  useLayoutEffect(() => { documentRef.current = document; }, [document]);
  useEffect(() => { styleRef.current = style; }, [style]);
  useLayoutEffect(() => { onDocumentChangeRef.current = onDocumentChange; }, [onDocumentChange]);
  useLayoutEffect(() => { onPresetInkReconciledRef.current = onPresetInkReconciled; }, [onPresetInkReconciled]);
  // 펜선 그룹을 다시 짓는 효과보다 먼저 돈다 — 다시 지을 때 늘 지금 외곽선 설정을 쓴다.
  useEffect(() => { outlineRef.current = outline; }, [outline]);
  useEffect(() => {
    toolsRef.current = { tool, eraseMode, eraseRadiusPx, symmetry, pressureMode, layerId: activeLayerId };
  }, [activeLayerId, eraseMode, eraseRadiusPx, pressureMode, symmetry, tool]);

  useEffect(() => {
    setActiveState(false);
    setPreferredLayerId(null);
    setNotice(null);
    setLoadedSession(null);
    setDocument(emptyDocument);
    historyRef.current = { past: [], future: [] };
    if (controlled || !isCurrent()) return;
    let current = true;
    void loadCharacterSurfaceInkDocument(inkStorageKey).then((loaded) => {
      if (!current || !isCurrent()) return;
      setDocument(loaded);
      setLoadedSession(session);
      setNotice(null);
    }).catch((error: unknown) => {
      if (current && isCurrent()) setNotice(error instanceof Error ? error.message : notices.readFailed());
    });
    return () => { current = false; };
  }, [controlled, emptyDocument, inkStorageKey, isCurrent, session]);

  useEffect(() => {
    if (controlled || !ready || !isCurrent()) return;
    let current = true;
    void saveCharacterSurfaceInkDocument(inkStorageKey, document).catch((error: unknown) => {
      if (current && isCurrent()) setNotice(notices.storeFailed(error instanceof Error ? error.message : notices.storeFailedReason()));
    });
    return () => { current = false; };
  }, [controlled, document, inkStorageKey, isCurrent, ready]);

  useEffect(() => {
    // 마지막 획을 지우면 이전 효과의 정리가 그룹을 제거한다. 첫 획 전까지는 장면에 연결할 것이 없다.
    if (!hasInk || !ready || h.status !== "ready") return;
    const capture = h.captureRef?.current;
    if (!capture?.scene) return;
    const scene = capture.scene;
    const modelRoot = h.vrm?.scene;
    let group: Group | null = null;
    const clearGroup = () => {
      if (!group) return;
      disposeCharacterSurfaceInkGroup(group);
      if (inkGroupRef.current === group) inkGroupRef.current = null;
      group = null;
      h.texturePaintInvalidateRef?.current?.();
    };
    const rebuild = () => {
      clearGroup();
      if (!isCurrent()) return;
      if (modelRoot && scene.getObjectById(modelRoot.id) !== modelRoot) return;
      const reconciled = reconcileCharacterSurfaceInkTopology(document, modelKey, scene);
      if (reconciled !== document && !controlled) {
        documentRef.current = reconciled;
        setDocument(reconciled);
        return;
      }
      if (canUpgradeInk && reconciled !== document && onPresetInkReconciledRef.current) {
        const upgraded = upgradeReconciledPresetInk(document, reconciled);
        if (upgraded !== document) {
          onPresetInkReconciledRef.current(upgraded);
        }
      }
      // V3 미리보기의 파생 상태는 원본 문서나 별도 저장소에 쓰지 않는다.
      if (controlled && reconciled.layers.some((layer) => layer.strokes.some((stroke) => stroke.status !== "valid"))) {
        setNotice(notices.topologyPreserved());
      }
      group = rebuildCharacterSurfaceInkGroup(scene, reconciled, modelRoot ?? scene, { outline: outlineRef.current });
      inkGroupRef.current = group;
      h.texturePaintInvalidateRef?.current?.();
    };
    // R3F can attach the primitive after the host becomes ready without replacing the capture scene.
    modelRoot?.addEventListener("added", rebuild);
    modelRoot?.addEventListener("removed", clearGroup);
    rebuild();
    return () => {
      modelRoot?.removeEventListener("added", rebuild);
      modelRoot?.removeEventListener("removed", clearGroup);
      clearGroup();
    };
  }, [canUpgradeInk, controlled, document, hasInk, h.captureRef, h.captureSceneGeneration, h.status, h.texturePaintInvalidateRef, h.vrm, isCurrent, ready, modelKey, revisionKey]);

  // 세션 외곽선 색이 바뀌면 「외곽선 색 따라가기」 리본의 색만 제자리에서 바꾼다(다시 짓지 않는다). 툰 재질 동기화가
  // 같은 변경으로 원본 메시 외곽선 색을 다음 프레임에 바꾸므로, 한 프레임 뒤에 한 번 더 맞춘다.
  useEffect(() => {
    if (!hasInk && !needsModelOutline) return;
    const recolor = () => {
      const group = inkGroupRef.current;
      if (group && recolorCharacterSurfaceInkGroup(group, outlineRef.current) > 0) h.texturePaintInvalidateRef?.current?.();
      if (needsModelOutline) setModelOutline(modelOutlineColor(h.vrm?.scene ?? null));
    };
    recolor();
    if (typeof globalThis.requestAnimationFrame !== "function") return;
    const frame = globalThis.requestAnimationFrame(recolor);
    return () => globalThis.cancelAnimationFrame(frame);
  }, [h.texturePaintInvalidateRef, h.vrm, hasInk, needsModelOutline, outlineColorHex, outlineShaderMode]);

  const commitDocument = useCallback((next: CharacterSurfaceInkDocument): boolean => {
    if (!isCurrent() || next === documentRef.current) return false;
    if (!editable) {
      setNotice(ready ? notices.previewLocked() : notices.notLoaded());
      return false;
    }
    let validated: CharacterSurfaceInkDocument;
    try {
      validated = validateCharacterSurfaceInkDocument(next);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : notices.saveFailed());
      return false;
    }
    if (controlled) {
      if (!onDocumentChangeRef.current || onDocumentChangeRef.current(validated) === false) return false;
      documentRef.current = validated;
      return true;
    }
    historyRef.current.past.push(documentRef.current);
    if (historyRef.current.past.length > 80) historyRef.current.past.shift();
    historyRef.current.future = [];
    documentRef.current = validated;
    setDocument(validated);
    setHistoryRevision((value) => value + 1);
    return true;
  }, [controlled, editable, isCurrent, ready]);

  const deactivate = useCallback(() => setActiveState(false), []);
  const invalidate = useCallback(() => h.texturePaintInvalidateRef?.current?.(), [h.texturePaintInvalidateRef]);

  const { cancelInput, inProgress } = useCharacterSurfaceInkCanvasInput({
    active,
    editable,
    tool,
    h,
    modelKey,
    readAuthoringSnapshot,
    documentRef,
    styleRef,
    toolsRef,
    inkGroupRef,
    commitDocument,
    notify: setNotice,
    deactivate,
  });

  const layerActions = useCharacterSurfaceInkLayerActions({
    documentRef,
    activeLayerId,
    editable,
    selectPreferredLayer: setPreferredLayerId,
    commitDocument,
    notify: setNotice,
    inkGroupRef,
    invalidate,
  });

  const undo = useCallback(() => {
    if (!ready || !isCurrent() || cancelInput()) return;
    if (controlled) { authoringUndo?.(); return; }
    const previous = historyRef.current.past.pop();
    if (!previous) return;
    historyRef.current.future.push(documentRef.current);
    documentRef.current = previous;
    setDocument(previous);
    setHistoryRevision((value) => value + 1);
  }, [authoringUndo, cancelInput, controlled, isCurrent, ready]);

  const redo = useCallback(() => {
    if (!ready || !isCurrent() || cancelInput()) return;
    if (controlled) { authoringRedo?.(); return; }
    const next = historyRef.current.future.pop();
    if (!next) return;
    historyRef.current.past.push(documentRef.current);
    documentRef.current = next;
    setDocument(next);
    setHistoryRevision((value) => value + 1);
  }, [authoringRedo, cancelInput, controlled, isCurrent, ready]);

  const removeStroke = useCallback((strokeId: string) => {
    const current = documentRef.current;
    const layer = current.layers.find((candidate) => candidate.strokes.some((stroke) => stroke.strokeId === strokeId));
    if (!layer) return;
    const block = characterSurfaceInkLayerEditBlock(current, layer.layerId);
    if (block) {
      setNotice(notices.blocked(block, "erase"));
      return;
    }
    commitDocument(removeCharacterSurfaceInkStroke(current, strokeId));
  }, [commitDocument]);

  const importJson = useCallback((value: string): boolean => {
    if (!isCurrent()) return false;
    try {
      if (!commitDocument(parseCharacterSurfaceInkDocument(value))) return false;
      setNotice(notices.imported());
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : notices.importFailed());
      return false;
    }
  }, [commitDocument, isCurrent]);

  const setActive = useCallback((next: boolean) => {
    if (!isCurrent()) return;
    if (next && !editable) {
      setNotice(ready ? notices.previewLocked() : notices.notLoaded());
      return;
    }
    setActiveState(next);
    // 그리기 막대가 고른 도구의 안내를 늘 보여 주므로, 들어갈 때 · 나올 때 지난 알림만 지운다.
    setNotice(null);
  }, [editable, isCurrent, ready]);

  const setStyle = useCallback((patch: Partial<CharacterSurfaceInkStyle>) => {
    setStyleState((current) => Object.freeze({ ...current, ...patch }));
    if (BRUSH_SHAPE_KEYS.some((key) => key in patch)) setBrushStyleId(null);
  }, []);

  const selectBrushStyle = useCallback((id: CharacterSurfaceInkBrushStyleId) => {
    setStyleState((current) => Object.freeze(applyCharacterSurfaceInkBrushStyle(current, id)));
    setBrushStyleId(id);
  }, []);

  /** 지우개 · 좌우 대칭이 쓰는 BVH 런타임을 미리 불러 둔다(처음 고를 때 한 번). */
  const preloadBvh = useCallback((failure: string | null) => {
    void characterSurfaceInkBvhLoader.load().catch(() => { if (failure) setNotice(failure); });
  }, []);

  const setTool = useCallback((next: CharacterSurfaceInkTool) => {
    setToolState(next);
    if (next === "eraser") preloadBvh(notices.eraserUnavailable());
    // 그리는 중에 도구를 바꾸면 막대 안내가 새 도구로 바뀐다. 지난 도구의 알림은 지운다.
    if (active) setNotice(null);
  }, [active, preloadBvh]);

  const setSymmetry = useCallback((next: boolean) => {
    setSymmetryState(next);
    if (next) preloadBvh(null);
  }, [preloadBvh]);

  const setEraseRadiusPx = useCallback((radius: number) => setEraseRadiusState(clampEraseRadius(radius)), []);

  const layers = useMemo(() => characterSurfaceInkLayerViews(document), [document]);
  const outlineColor = sessionOutline ?? (needsModelOutline ? modelOutline : null) ?? style.color;

  return Object.freeze({
    ...layerActions,
    active,
    setActive,
    editable,
    document,
    style,
    setStyle,
    strokeCount,
    inProgress,
    canUndo: ready && (inProgress || (controlled ? authoringCanUndo : historyRef.current.past.length > 0 && historyRevision >= 0)),
    canRedo: ready && (controlled ? authoringCanRedo : historyRef.current.future.length > 0 && historyRevision >= 0),
    undo,
    redo,
    removeStroke,
    exportJson: () => JSON.stringify(isCurrent() && ready ? documentRef.current : emptyDocument, null, 2),
    importJson,
    notice,
    tool,
    setTool,
    eraseMode,
    setEraseMode,
    eraseRadiusPx,
    setEraseRadiusPx,
    symmetry,
    setSymmetry,
    brushStyleId,
    selectBrushStyle,
    pressureMode,
    setPressureMode,
    outlineColor,
    layers,
    activeLayerId,
  });
}
