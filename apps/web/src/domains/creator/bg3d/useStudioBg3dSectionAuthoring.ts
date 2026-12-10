import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { studioBg3dSectionPlaneFromPoints, type StudioBg3dSectionPlane, type StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import { createStudioBg3dSectionCommands, studioBg3dSectionEditingAvailable, type StudioBg3dSectionHost, type StudioBg3dSectionPickMode, type StudioBg3dSectionPorts } from "./studio-bg3d-section-ports";
import { EMPTY_STUDIO_BG3D_SECTION_STATUS, type StudioBg3dSectionStatus } from "./studio-bg3d-section-runtime";
import { createStudioBg3dSectionKeyboard } from "./studio-bg3d-section-keyboard";
import { StudioBg3dSectionTransformController } from "./studio-bg3d-section-transform";

interface Draft { readonly mode: StudioBg3dSectionPickMode; readonly points: readonly StudioBg3dSectionVector[]; readonly scope: unknown; readonly shot: string | undefined; readonly planes: string }
interface Editor { readonly active: boolean; readonly selectedId: string | null; readonly mode: "translate" | "rotate" }
const supportsPicking = (host: StudioBg3dSectionHost) => !host.effectiveIsQuadView && !host.immersiveSceneActive && host.materialBackend !== "webgpu";

export function useStudioBg3dSectionAuthoring(host: StudioBg3dSectionHost) {
  const hostRef = useRef(host); hostRef.current = host;
  const [draft, setDraft] = useState<Draft | null>(null), draftRef = useRef<Draft | null>(null);
  const [editor, setEditor] = useState<Editor>({ active: false, selectedId: null, mode: "translate" }), editorRef = useRef(editor);
  const [previewPlanes, setPreviewPlanes] = useState<readonly StudioBg3dSectionPlane[] | null>(null), [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<StudioBg3dSectionStatus>(EMPTY_STUDIO_BG3D_SECTION_STATUS), selectNewest = useRef(false);
  const transformRef = useRef<StudioBg3dSectionTransformController | null>(null);
  if (!transformRef.current) transformRef.current = new StudioBg3dSectionTransformController({
    available: () => studioBg3dSectionEditingAvailable(hostRef.current) && supportsPicking(hostRef.current)
      && (!hostRef.current.isTransforming || Boolean(transformRef.current?.dragging)),
    read: () => {
      const current = hostRef.current, document = current.physicsRuntimeSourceRef?.current.document;
      return document ? { planes: document.render.sectionPlanes ?? [], session: current.modalAssetSessionRef?.current, shot: document.activeShotId } : null;
    },
    preview: setPreviewPlanes,
    dragging: (value) => { setDragging(value); hostRef.current.setIsTransforming?.(value); },
    commit: (id, patch) => createStudioBg3dSectionCommands(hostRef.current).update(id, patch),
    report: (message) => hostRef.current.setError?.(message),
  });
  const transform = transformRef.current, commands = createStudioBg3dSectionCommands(host), scope = host.modalAssetSessionRef?.current;
  const document = host.physicsRuntimeSourceRef?.current.document, shot = document?.activeShotId, planes = JSON.stringify(document?.render.sectionPlanes ?? []);
  const identity = useRef({ scope, shot });
  const pickDisabled = commands.disabled || !supportsPicking(host) || Boolean(host.isTransforming && !transform.dragging);
  const writeEditor = (next: Editor) => { editorRef.current = next; setEditor(next); };
  const clearPick = () => { draftRef.current = null; setDraft(null); };
  const exit = () => { transform.cancel(); clearPick(); selectNewest.current = false; writeEditor({ ...editorRef.current, active: false }); };
  const enter = (id?: string): string | null => {
    const current = hostRef.current;
    if (!studioBg3dSectionEditingAvailable(current) || !supportsPicking(current) || current.isTransforming) return "일반 WebGL 단일 화면에서 단면을 조작해 주세요.";
    const nextPlanes = current.physicsRuntimeSourceRef?.current.document.render.sectionPlanes ?? [];
    if (id && !nextPlanes.some((plane) => plane.id === id)) return "선택한 단면이 없어졌어요.";
    current.cancelCustomModelPlacement?.(); current.setMeasurementActive?.(false); current.finishCameraLensGesture?.(); clearPick(); current.setActivePanelTab?.("view");
    const selectedId = id ?? (nextPlanes.some((plane) => plane.id === editorRef.current.selectedId) ? editorRef.current.selectedId : nextPlanes[0]?.id ?? null);
    writeEditor({ ...editorRef.current, active: true, selectedId }); return null;
  };
  const created = (error: string | null) => {
    if (error) return error;
    clearPick(); enter(); selectNewest.current = true; return null;
  };
  const setMode = (mode: "translate" | "rotate") => { if (!transform.dragging) writeEditor({ ...editorRef.current, mode }); };
  const reconcile = useEffectEvent(() => {
    if (identity.current.scope !== scope || identity.current.shot !== shot || pickDisabled) {
      identity.current = { scope, shot }; exit(); return;
    }
    if (transform.dragging) { transform.cancel(); clearPick(); return; }
    if (draftRef.current && draftRef.current.planes !== planes) clearPick();
    const current = editorRef.current;
    if (selectNewest.current) { selectNewest.current = false; writeEditor({ ...current, selectedId: commands.planes.at(-1)?.id ?? null }); }
    else if (current.selectedId && !commands.planes.some((plane) => plane.id === current.selectedId)) writeEditor({ ...current, selectedId: commands.planes[0]?.id ?? null });
  });
  useLayoutEffect(() => { reconcile(); }, [pickDisabled, planes, scope, shot]);
  useEffect(() => () => transform.cancel(), [transform]);
  const keyboard = useEffectEvent((event: KeyboardEvent) => createStudioBg3dSectionKeyboard({
    readScope: () => hostRef.current.modalDialogRef?.current ?? null, isOpen: () => hostRef.current.open === true,
    isActive: () => editorRef.current.active || draftRef.current !== null, isDragging: () => transform.dragging,
    toggle: () => { if (editorRef.current.active || draftRef.current) { exit(); return true; } const error = enter(); hostRef.current.setError?.(error); return error === null; },
    exit, setMode, remove: () => { const id = editorRef.current.selectedId; if (id && !draftRef.current) hostRef.current.setError?.(createStudioBg3dSectionCommands(hostRef.current).remove(id)); },
  })(event));
  useEffect(() => { const onKey = (event: KeyboardEvent) => keyboard(event); window.addEventListener("keydown", onKey, true); return () => window.removeEventListener("keydown", onKey, true); }, []);
  const onPoint = (point: StudioBg3dSectionVector, normal: StudioBg3dSectionVector | null) => {
    const current = draftRef.current, latest = hostRef.current;
    if (!current || !studioBg3dSectionEditingAvailable(latest) || current.scope !== latest.modalAssetSessionRef?.current
      || current.shot !== latest.physicsRuntimeSourceRef?.current.document.activeShotId
      || current.planes !== JSON.stringify(latest.physicsRuntimeSourceRef?.current.document.render.sectionPlanes ?? [])) { exit(); return; }
    try {
      let error: string | null;
      if (current.mode === "face") {
        if (!normal) { latest.setError?.("모델의 보이는 면을 클릭해 주세요."); return; }
        error = createStudioBg3dSectionCommands(latest).add(point, [-normal[0], -normal[1], -normal[2]]);
      } else {
        const points = [...current.points, point];
        if (points.length < 3) { const next = { ...current, points }; draftRef.current = next; setDraft(next); return; }
        const plane = studioBg3dSectionPlaneFromPoints(points);
        error = createStudioBg3dSectionCommands(latest).add(plane.origin, plane.normal);
      }
      latest.setError?.(created(error));
    } catch (cause) { latest.setError?.(cause instanceof Error ? cause.message : "평면을 만들지 못했어요."); }
  };
  const ports: StudioBg3dSectionPorts = {
    ...commands, disabled: commands.disabled || dragging, status, pickDisabled, pick: draft ? { mode: draft.mode, count: draft.points.length } : null, cancelPick: exit,
    addAxis: (axis) => created(createStudioBg3dSectionCommands(hostRef.current).addAxis(axis)),
    editor: { ...editor, dragging, setActive: (active) => { if (active) return enter(); exit(); return null; }, select: enter, setMode },
    beginPick(mode) {
      const current = hostRef.current;
      if (pickDisabled || !studioBg3dSectionEditingAvailable(current)) return "일반 WebGL 단일 화면에서 단면 위치를 선택해 주세요.";
      if (commands.planes.length >= 24 || commands.planes.filter((plane) => plane.enabled).length >= 3) return "단면은 24개까지 저장하고 3개까지 동시에 켤 수 있어요.";
      transform.cancel(); current.cancelCustomModelPlacement?.(); current.setMeasurementActive?.(false); current.finishCameraLensGesture?.();
      const next: Draft = { mode, points: [], scope, shot, planes }; draftRef.current = next; setDraft(next); current.setError?.(null); return null;
    },
  };
  const onStatus = (next: StudioBg3dSectionStatus) => {
    setStatus(next);
    host.setSectionCapSummary?.({ enabled: next.active > 0 && !next.error, activeSectionPlaneCount: next.active,
      cutawayEnabled: false, cutawayHiddenWallCount: 0, effectiveRenderStrategy: next.active ? "section-caps-only" : "none",
      capLoopCount: next.loops, capTriangleCount: next.triangles, capAreaM2: next.area });
  };
  return { ports, points: draft?.points ?? [], active: (editor.active || Boolean(draft)) && !pickDisabled, busy: Boolean(draft) || dragging,
    selectedPlane: commands.planes.find((plane) => plane.id === editor.selectedId) ?? null, previewPlanes, transform, onPoint, cancelPick: exit, cancel: exit, onStatus };
}
