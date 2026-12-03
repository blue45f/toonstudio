/**
 * Thin Studio UI surface for Hybrid DCC workspace (product exposure).
 * Pure workspace kernels drive state; this panel is the React shell only.
 */

import { CircleHelp, Redo2, Undo2 } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import {
  createStudioHybridDccComponentSelection,
  mutateStudioHybridDccComponentSelection,
  resolveStudioHybridDccSelectedOrDefaultFaceIds,
  resolveStudioHybridDccSelectedOrDefaultUndirectedEdgeIds,
  type StudioHybridDccComponentMode,
  type StudioHybridDccComponentSelection,
  type StudioHybridDccMeshSelectionSource,
  type StudioHybridDccSelectionMode,
  type StudioHybridDccSelectionOperation,
  type StudioHybridDccSelectionResult,
} from "./studio-hybrid-dcc-component-selection";
import {
  workspaceAddActiveModifier,
  workspaceApplyActiveModelingRecipe,
  workspaceApplyActiveModifierStack,
  workspaceMoveActiveModifier,
  workspacePatchActiveModifier,
  workspaceRefreshModifierPreviews,
  workspaceRemoveActiveModifier,
  workspaceToggleActiveModifier,
} from "./studio-hybrid-dcc-modifier-workspace";
import { workspaceLoadEditableRoomPreset } from "./studio-hybrid-dcc-room-workspace";
import { createStudioHybridDccUvAtlasHost } from "./studio-hybrid-dcc-uv-atlas-host";
import {
  createStudioHybridDccWorkspace,
  workspaceAddUnitCube,
  workspaceCommitObjectTransform,
  workspaceDeleteActive,
  workspaceDiagnostics,
  workspaceDuplicateActive,
  workspaceReconcileSelectionAfterHistory,
  workspaceRedo,
  workspaceSelectAsset,
  workspaceSetAssetVisibility,
  workspaceSubdivideActive,
  workspaceUndo,
  type StudioHybridDccWorkspace,
} from "./studio-hybrid-dcc-workspace";
import { workspaceAddStarterPrimitive } from "./studio-hybrid-dcc-primitives";
import { StudioHybridDccPrimitiveBar } from "./StudioHybridDccPrimitiveBar";
import { StudioHybridDccSelectionMetrics } from "./StudioHybridDccSelectionMetrics";
import {
  StudioHybridDccModifierInspector,
  type StudioHybridDccModifierStackView,
  type StudioHybridDccModifierView,
} from "./StudioHybridDccModifierInspector";
import { StudioHybridDccEnvironmentNotice } from "./StudioHybridDccEnvironmentNotice";
import { StudioHybridDccIntro, type StudioHybridDccStartKind } from "./StudioHybridDccIntro";
import { StudioHybridDccViewport } from "./StudioHybridDccViewport";
import { StudioHybridDccFileTools } from "./StudioHybridDccFileTools";
import { useStudioHybridDccFileTools } from "./useStudioHybridDccFileTools";
import { useStudioHybridDccWorkspaceLease } from "./useStudioHybridDccWorkspaceLease";
import { studioHybridDccHandoffAnnouncement, studioHybridDccToonHandoffNotice } from "./materials/studio-hybrid-dcc-toon-handoff-copy";
import { useStudioHybridDccNativeImport } from "./native-import/useStudioHybridDccNativeImport";
import { StudioHybridDccNativeImportStatus } from "./native-import/StudioHybridDccNativeImportStatus";
import {
  StudioHybridDccExpertTools,
  StudioHybridDccModeTabs,
  StudioHybridDccToolTiles,
} from "./StudioHybridDccWorkbenchChrome";
import {
  buildStudioHybridDccExpertToolGroups,
  buildStudioHybridDccQuickTools,
  type StudioHybridDccRunResult,
  type StudioHybridDccToolContext,
} from "./studio-hybrid-dcc-tool-catalog";
import { detectStudioHybridDccWebglCapability } from "./studio-hybrid-dcc-webgl-probe";
import { describeStudioHybridDccOperationError, isStudioHybridDccRunResult } from "./studio-hybrid-dcc-operation-feedback";
import { frozenStatus3Text } from "../studio-frozen3-status-i18n";
import { useStudioHybridDccModeLabel } from "./studio-hybrid-dcc-workbench-modes";

import type { StudioHybridDccBg3dHandoffResult } from "./studio-hybrid-dcc-bg3d-handoff";
import type { StudioHybridDccPersistenceReceiptEvidence } from "./studio-hybrid-dcc-persistence";
import { StudioHybridDccSculptTools } from "./StudioHybridDccSculptTools";
import { useStudioHybridDccSculptStroke } from "./useStudioHybridDccSculptStroke";
import { commitStudioHybridDccSculptStroke } from "./studio-hybrid-dcc-sculpt-stroke-workspace";
import type { StudioDccWorkbenchMode } from "../studio-workspace-route";
import {
  PERSISTENCE_TONE_CLASS,
  STUDIO_HYBRID_DCC_MODE_GUIDE,
  STUDIO_HYBRID_DCC_PERSISTENCE_COPY,
  type StudioHybridDccPersistenceStatus,
} from "./studio-hybrid-dcc-panel-copy";

import { Studio3dModeSwitcher } from "../studio-shell/StudioSpecialistSuiteBar";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { friendlyHybridDccAssetName } from "./studio-hybrid-dcc-asset-label";

export type { StudioHybridDccPersistenceStatus };

function hybridDccSelectionSource(
  workspace: StudioHybridDccWorkspace,
  assetId = workspace.activeAssetId,
): StudioHybridDccMeshSelectionSource | null {
  if (!assetId) return null;
  const record = workspace.session.state.geometry.records[assetId];
  if (!record) return null;
  return {
    assetId,
    mesh: record.mesh,
    meshRevision: record.revision,
    sourceHash: record.meshHash,
  };
}

function selectionResultValue<T>(result: StudioHybridDccSelectionResult<T>): T {
  if (result.ok) return result.value;
  throw new Error(result.diagnostics.map(({ message }) => message).join(" · "));
}

function alignHybridDccSelectionToWorkspace(
  selection: StudioHybridDccComponentSelection,
  workspace: StudioHybridDccWorkspace,
): StudioHybridDccComponentSelection {
  const source = hybridDccSelectionSource(workspace);
  if (!source) return createStudioHybridDccComponentSelection();
  if (selection.mode === "object") {
    return selectionResultValue(mutateStudioHybridDccComponentSelection(selection, {
      mode: "object",
      operation: "replace",
      ids: [source.assetId],
      activeId: source.assetId,
    }));
  }
  if (selection.provenance?.assetId === source.assetId
    && selection.provenance.meshRevision === source.meshRevision
    && selection.provenance.sourceHash === source.sourceHash) {
    return selection;
  }
  return selectionResultValue(mutateStudioHybridDccComponentSelection(
    createStudioHybridDccComponentSelection(),
    {
      mode: selection.mode,
      operation: "replace",
      ids: [],
      source,
    },
  ));
}

export interface StudioHybridDccPanelProps {
  /** Opens the shipping Shot/NPR editor with verified derivatives of the DCC authority. */
  readonly onOpenInBackground3D?: (result: StudioHybridDccBg3dHandoffResult) => void;
  readonly initialWorkspace?: StudioHybridDccWorkspace;
  readonly workspaceDocumentId?: string;
  readonly onWorkspaceChange?: (workspace: StudioHybridDccWorkspace) => void;
  readonly persistenceReceipt?: StudioHybridDccPersistenceReceiptEvidence;
  readonly persistenceStatus?: StudioHybridDccPersistenceStatus;
  readonly workbenchMode?: StudioDccWorkbenchMode;
  readonly onWorkbenchModeChange?: (mode: StudioDccWorkbenchMode) => void;
}

const TOPBAR_BUTTON_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";

export function StudioHybridDccPanel({
  initialWorkspace,
  onOpenInBackground3D,
  onWorkspaceChange,
  onWorkbenchModeChange,
  persistenceReceipt,
  persistenceStatus,
  workbenchMode: controlledWorkbenchMode,
  workspaceDocumentId,
}: StudioHybridDccPanelProps) {
  const bt = useBilingual("StudioHybridDccPanel");
  const modeLabel = useStudioHybridDccModeLabel();
  const introId = useId();
  const [ws, setWs] = useState<StudioHybridDccWorkspace>(() =>
    initialWorkspace ?? createStudioHybridDccWorkspace(workspaceDocumentId ?? "ui-workspace"),
  );
  // null = 자동(장면이 비었을 때만 안내). 사용자가 열거나 닫으면 이번 실행 동안 그 선택을 따른다.
  const [introPreference, setIntroPreference] = useState<boolean | null>(null);
  const [componentSelection, setComponentSelection] =
    useState<StudioHybridDccComponentSelection>(() => alignHybridDccSelectionToWorkspace(
      createStudioHybridDccComponentSelection(),
      ws,
    ));
  const defaultReadyLog = bt(
    "준비됨 · 큐브를 추가하거나 모델을 가져와 3D 제작을 시작하세요.",
    "Ready · Add a cube or import a model to start.",
  );
  const [log, setLog] = useState<string>(() => defaultReadyLog);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  // null = 아직 확인 전. 확인이 끝나면 뷰포트와 상단 안내가 같은 결과를 쓴다.
  const [webglSupported, setWebglSupported] = useState<boolean | null>(null);
  const recheckWebgl = () => setWebglSupported(detectStudioHybridDccWebglCapability());
  const [localWorkbenchMode, setLocalWorkbenchMode] =
    useState<StudioDccWorkbenchMode>("model");
  const workbenchMode = controlledWorkbenchMode ?? localWorkbenchMode;
  const changeWorkbenchMode = (mode: StudioDccWorkbenchMode) => {
    if (controlledWorkbenchMode === undefined) setLocalWorkbenchMode(mode);
    onWorkbenchModeChange?.(mode);
  };
  const [modifierError, setModifierError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sculptScopeRef = useRef<HTMLElement>(null);
  const mountedRef = useRef(true);
  const runGenerationRef = useRef(0);
  const handoffAbortRef = useRef<AbortController | null>(null);
  const previewRestoreLeaseRef = useRef<{
    readonly workspace: StudioHybridDccWorkspace;
    promise: Promise<StudioHybridDccWorkspace> | null;
  } | null>(null);
  if (!previewRestoreLeaseRef.current) {
    previewRestoreLeaseRef.current = { workspace: ws, promise: null };
  }
  const lastEmittedWorkspaceRef = useRef(ws);
  const emitWorkspaceChange = useEffectEvent((workspace: StudioHybridDccWorkspace) => {
    onWorkspaceChange?.(workspace);
  });

  useEffect(() => {
    setWebglSupported(detectStudioHybridDccWebglCapability());
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runGenerationRef.current += 1;
      handoffAbortRef.current?.abort();
      handoffAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (lastEmittedWorkspaceRef.current === ws) return;
    lastEmittedWorkspaceRef.current = ws;
    emitWorkspaceChange(ws);
  }, [ws]);

  useEffect(() => {
    const lease = previewRestoreLeaseRef.current!;
    lease.promise ??= workspaceRefreshModifierPreviews(lease.workspace);
    let cancelled = false;
    void lease.promise
      .then((next) => {
        if (cancelled || next === lease.workspace) return;
        setWs((current) => current === lease.workspace ? next : current);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setModifierError(message);
        setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.previewRestoreFailed", { detail: message }, "비파괴 변형 미리보기 복구 실패 · {detail}"));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const run = async (
    label: string,
    fn: () =>
      | StudioHybridDccWorkspace
      | StudioHybridDccRunResult
      | Promise<StudioHybridDccWorkspace | StudioHybridDccRunResult>,
    canCommit: () => boolean = () => true,
    onCommitted?: () => void,
  ) => {
    const generation = ++runGenerationRef.current;
    setWorkspaceBusy(true);
    try {
      const result = await fn();
      const raw = isStudioHybridDccRunResult(result) ? result.workspace : result;
      const requestedSelection = isStudioHybridDccRunResult(result)
        ? result.selection
        : undefined;
      const next = await workspaceRefreshModifierPreviews(raw);
      if (!mountedRef.current || generation !== runGenerationRef.current || !canCommit()) return;
      setWs(next);
      onCommitted?.();
      setComponentSelection((current) => alignHybridDccSelectionToWorkspace(
        requestedSelection ?? current,
        next,
      ));
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.runCompleted", { label, objects: Object.keys(next.session.state.geometry.records).length, shots: next.bridge.shots.length, uv: next.activeAssetId && next.session.state.geometry.records[next.activeAssetId]?.mesh.uvLayer ? bt("면 코너 UV", "Face-corner UVs") : frozenStatus3Text("studio.frozenStatus3.hybrid.uvNone", "없음"), errors: workspaceDiagnostics(next).errorCount }, "{label} 완료 · 오브젝트 {objects}개 · 컷 {shots}개 · UV {uv} · 오류 {errors}개"));
    } catch (error) {
      if (!mountedRef.current || generation !== runGenerationRef.current || !canCommit()) return;
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.runFailed", { label, detail: describeStudioHybridDccOperationError(bt, error) }, "{label} 실패 · {detail}"));
    } finally {
      if (mountedRef.current && generation === runGenerationRef.current) setWorkspaceBusy(false);
    }
  };
  const sculpt = useStudioHybridDccSculptStroke({
    workspace: ws, workspaceDocumentId, enabled: workbenchMode === "sculpt", externalBusy: workspaceBusy, scopeRef: sculptScopeRef,
    commit: async (receipt, isCurrent, onPublished) => {
      let published = false;
      await run(bt("브러시 조형", "Sculpt stroke"), () => commitStudioHybridDccSculptStroke(ws, receipt), isCurrent,
        () => { published = true; onPublished(); });
      return published;
    },
  });
  const busy = workspaceBusy || sculpt.engaged;
  const fileTools = useStudioHybridDccFileTools({ workspace: ws, workspaceDocumentId, busy, run });
  const modelImport = useStudioHybridDccNativeImport({ workspace: ws, workspaceDocumentId, busy, run });
  const captureWorkspaceLease = useStudioHybridDccWorkspaceLease(ws, workspaceDocumentId, Boolean(onOpenInBackground3D));
  const runModifier = (
    label: string,
    fn: () => StudioHybridDccWorkspace | Promise<StudioHybridDccWorkspace>,
  ) => {
    setModifierError(null);
    void run(label, async () => {
      try {
        return await fn();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setModifierError(message);
        throw error;
      }
    });
  };

  const diag = workspaceDiagnostics(ws);
  const authorityRecords = Object.values(ws.session.state.geometry.records)
    .toSorted((left, right) =>
      left.assetId < right.assetId ? -1 : left.assetId > right.assetId ? 1 : 0);
  const activeRecord = ws.activeAssetId
    ? ws.session.state.geometry.records[ws.activeAssetId] ?? null
    : null;
  const activeAssetIndex = activeRecord
    ? authorityRecords.findIndex(({ assetId }) => assetId === activeRecord.assetId)
    : -1;
  const activeFriendlyName = activeRecord
    ? friendlyHybridDccAssetName(bt, activeRecord.assetId, Math.max(0, activeAssetIndex))
    : null;
  const activeRights = ws.activeAssetId
    ? ws.session.state.rightsBom.find(({ assetId }) => assetId === ws.activeAssetId) ?? null
    : null;
  const activeTransform = ws.activeAssetId
    ? ws.session.state.objectTransforms[ws.activeAssetId] ?? null
    : null;
  const modifierStackView: StudioHybridDccModifierStackView = {
    modifiers: activeRecord
      ? activeRecord.modifierStack.modifiers.map((m): StudioHybridDccModifierView => {
          switch (m.kind) {
            case "mirror":
              return { id: m.id, kind: m.kind, enabled: m.enabled, axis: m.axis, merge: m.merge, mergeThreshold: m.mergeThreshold, bisect: m.bisect, clip: m.clip };
            case "array":
              return { id: m.id, kind: m.kind, enabled: m.enabled, count: m.count, offset: m.offset, mode: m.mode, radialAngleRad: m.radialAngleRad, realizeInstances: m.realizeInstances, useConstantOffset: m.useConstantOffset, useRelativeOffset: m.useRelativeOffset, relativeOffset: m.relativeOffset };
            case "boolean":
              return {
                id: m.id, kind: m.kind, enabled: m.enabled, operation: m.operation, operandId: m.operandAssetId ?? null,
                operandOptions: authorityRecords.filter(({ assetId }) => assetId !== activeRecord.assetId)
                  .map(({ assetId }, index) => ({ id: assetId, label: `${friendlyHybridDccAssetName(bt, assetId, index)} · ${assetId}` })),
              };
            case "solidify":
              return { id: m.id, kind: m.kind, enabled: m.enabled, thickness: m.thickness, evenThickness: m.evenThickness, rim: m.rim, offset: m.offset };
            case "bevel":
              return { id: m.id, kind: m.kind, enabled: m.enabled, amount: m.amount, segments: m.segments, angleLimitRad: m.angleLimitRad, weightInfluence: m.weightInfluence };
            case "subdivision":
              return { id: m.id, kind: m.kind, enabled: m.enabled, levels: m.levels, smooth: m.smooth };
            case "weld":
              return { id: m.id, kind: m.kind, enabled: m.enabled, quantum: m.quantum };
            case "decimate":
              return { id: m.id, kind: m.kind, enabled: m.enabled, ratio: m.ratio };
            case "simple-deform":
              return { id: m.id, kind: m.kind, enabled: m.enabled, mode: m.mode, axis: m.axis, angleRad: m.angleRad, factor: m.factor };
          }
        })
      : [],
  };

  const resolveSelectedFaces = (): readonly number[] => {
    const source = hybridDccSelectionSource(ws);
    if (!source) throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.selectObjectFirst", "먼저 오브젝트를 선택하세요."));
    if (componentSelection.mode !== "object" && componentSelection.mode !== "face") {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.faceToolGuide", "면 편집 도구예요. 3번 키 또는 ‘면’을 누른 뒤 면을 선택하세요."));
    }
    if (componentSelection.mode === "face" && componentSelection.elementIds.length === 0) {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.faceNoneSelected", "선택한 면이 없어요. 3D 화면에서 편집할 면을 먼저 선택하세요."));
    }
    return selectionResultValue(
      resolveStudioHybridDccSelectedOrDefaultFaceIds(componentSelection, source),
    ).ids;
  };
  const resolveSelectedEdge = (): number => {
    const source = hybridDccSelectionSource(ws);
    if (!source) throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.selectObjectFirst", "먼저 오브젝트를 선택하세요."));
    if (componentSelection.mode !== "object" && componentSelection.mode !== "edge") {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.edgeToolGuide", "모서리 편집 도구예요. 2번 키 또는 ‘선’을 누른 뒤 모서리를 선택하세요."));
    }
    if (componentSelection.mode === "edge" && componentSelection.elementIds.length === 0) {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.edgeNoneSelected", "선택한 모서리가 없어요. 3D 화면에서 편집할 모서리를 먼저 선택하세요."));
    }
    return selectionResultValue(
      resolveStudioHybridDccSelectedOrDefaultUndirectedEdgeIds(componentSelection, source),
    ).activeId;
  };
  const resolveSelectedEdges = (): readonly number[] => {
    const source = hybridDccSelectionSource(ws);
    if (!source) throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.selectObjectFirst", "먼저 오브젝트를 선택하세요."));
    if (componentSelection.mode !== "object" && componentSelection.mode !== "edge") {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.edgeToolGuide", "모서리 편집 도구예요. 2번 키 또는 ‘선’을 누른 뒤 모서리를 선택하세요."));
    }
    if (componentSelection.mode === "edge" && componentSelection.elementIds.length === 0) {
      throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.edgeNoneSelected", "선택한 모서리가 없어요. 3D 화면에서 편집할 모서리를 먼저 선택하세요."));
    }
    return selectionResultValue(
      resolveStudioHybridDccSelectedOrDefaultUndirectedEdgeIds(componentSelection, source),
    ).ids;
  };

  const selectWorkspaceAsset = (assetId: string | null) => {
    try {
      const next = workspaceSelectAsset(ws, assetId);
      setWs(next);
      setComponentSelection((current) => alignHybridDccSelectionToWorkspace(current, next));
    } catch (error) {
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.objectSelectFailed", { detail: error instanceof Error ? error.message : String(error) }, "오브젝트 선택 실패 · {detail}"));
    }
  };

  const changeComponentSelectionMode = (mode: StudioHybridDccSelectionMode) => {
    try {
      if (mode === "object") {
        const ids = ws.activeAssetId ? [ws.activeAssetId] : [];
        setComponentSelection((current) => selectionResultValue(
          mutateStudioHybridDccComponentSelection(current, {
            mode: "object",
            operation: "replace",
            ids,
            activeId: ws.activeAssetId,
          }),
        ));
        return;
      }
      const source = hybridDccSelectionSource(ws);
      if (!source) throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.startObjectFirst", "점·선·면 편집을 시작할 오브젝트를 먼저 선택하세요."));
      setComponentSelection((current) => selectionResultValue(
        mutateStudioHybridDccComponentSelection(current, {
          mode,
          operation: "replace",
          ids: [],
          source,
        }),
      ));
    } catch (error) {
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.modeChangeFailed", { detail: error instanceof Error ? error.message : String(error) }, "편집 선택 모드 변경 실패 · {detail}"));
    }
  };

  const selectMeshComponent = (
    assetId: string,
    mode: StudioHybridDccComponentMode,
    elementId: number,
    operation: StudioHybridDccSelectionOperation,
  ) => {
    try {
      const nextWorkspace = workspaceSelectAsset(ws, assetId);
      const source = hybridDccSelectionSource(nextWorkspace, assetId);
      if (!source) throw new Error(frozenStatus3Text("studio.frozenStatus3.hybrid.meshSourceNotFound", "선택한 메시 원본을 찾지 못했어요."));
      setWs(nextWorkspace);
      setComponentSelection((current) => {
        const base = current.mode === mode && current.provenance?.assetId === assetId
          ? current
          : createStudioHybridDccComponentSelection();
        return selectionResultValue(mutateStudioHybridDccComponentSelection(base, {
          mode,
          operation,
          ids: [elementId],
          activeId: operation === "replace" || operation === "add" ? elementId : undefined,
          source,
        }));
      });
    } catch (error) {
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.meshSelectFailed", { detail: error instanceof Error ? error.message : String(error) }, "메시 요소 선택 실패 · {detail}"));
    }
  };

  const clearMeshComponentSelection = () => {
    const source = hybridDccSelectionSource(ws);
    if (!source || componentSelection.mode === "object") return;
    try {
      setComponentSelection((current) => selectionResultValue(
        mutateStudioHybridDccComponentSelection(current, {
          mode: current.mode as StudioHybridDccComponentMode,
          operation: "replace",
          ids: [],
          source,
        }),
      ));
    } catch (error) {
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.clearSelectionFailed", { detail: error instanceof Error ? error.message : String(error) }, "선택 해제 실패 · {detail}"));
    }
  };

  const openInBackground3d = async () => {
    if (!onOpenInBackground3D || busy) return;
    const generation = ++runGenerationRef.current;
    const controller = new AbortController();
    const current = captureWorkspaceLease(controller);
    handoffAbortRef.current?.abort();
    handoffAbortRef.current = controller;
    setWorkspaceBusy(true);
    try {
      const { handoffStudioHybridDccWorkspaceToBg3d } = await import( "./studio-hybrid-dcc-bg3d-handoff"
      );
      if (!current()) return;
      const result = await handoffStudioHybridDccWorkspaceToBg3d(ws, {
        signal: controller.signal,
      });
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        generation !== runGenerationRef.current || !current()
      ) return;
      setLog(studioHybridDccHandoffAnnouncement(bt, result));
      onOpenInBackground3D(result);
    } catch (error) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        generation !== runGenerationRef.current || !current()
      ) return;
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.handoffFailed", { detail: error instanceof Error ? error.message : String(error) }, "3D 배경 편집기 전달 실패 · {detail}"));
    } finally {
      if (handoffAbortRef.current === controller) handoffAbortRef.current = null;
      if (mountedRef.current && generation === runGenerationRef.current) setWorkspaceBusy(false);
    }
  };

  const toolContext: StudioHybridDccToolContext = {
    bt,
    ws,
    componentSelection,
    resolveSelectedFaces,
    resolveSelectedEdge,
    resolveSelectedEdges,
    run,
    runModifier,
    setLog,
    downloadWorkfile: fileTools.save,
    downloadObj: fileTools.saveObj,
    pickImportFile: () => fileRef.current?.click(),
    canOpenInBackground3d: Boolean(onOpenInBackground3D),
    openInBackground3d,
    sculpt: { kind: sculpt.kind, dig: sculpt.carve },
  };
  const quickTools = buildStudioHybridDccQuickTools(workbenchMode, toolContext);

  const commitTransformComponent = (
    channel: "position" | "rotationEulerRad" | "scale",
    axis: 0 | 1 | 2,
    displayValue: string,
  ) => {
    if (!ws.activeAssetId || !activeTransform) return;
    const parsed = Number(displayValue);
    if (!Number.isFinite(parsed)) {
      setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.numberConvertFailed", "숫자 변환 실패: 유효한 숫자를 입력해 주세요."));
      return;
    }
    const value = channel === "rotationEulerRad" ? parsed * Math.PI / 180 : parsed;
    if (Math.abs(value - activeTransform[channel][axis]) <= 1e-12) return;
    const nextChannel = [...activeTransform[channel]] as [number, number, number];
    nextChannel[axis] = value;
    const next = { ...activeTransform, [channel]: nextChannel };
    const assetId = ws.activeAssetId;
    void run("숫자 변환", () => workspaceCommitObjectTransform(ws, assetId, next));
  };

  const hasActiveAsset = Boolean(ws.activeAssetId);
  const introVisible = introPreference ?? authorityRecords.length === 0;
  const startFromIntro = (kind: StudioHybridDccStartKind) => {
    if (kind === "import") {
      fileRef.current?.click();
      return;
    }
    if (kind === "room") {
      void run("편집 가능한 교실 세트", () => workspaceLoadEditableRoomPreset(ws, "classroom"));
      return;
    }
    void run("큐브 추가", () => workspaceAddUnitCube(ws));
  };
  const persistenceCopy = persistenceStatus ? STUDIO_HYBRID_DCC_PERSISTENCE_COPY[persistenceStatus] : null;
  const modeGuide = STUDIO_HYBRID_DCC_MODE_GUIDE[workbenchMode];

  const expertToolGroups = buildStudioHybridDccExpertToolGroups(toolContext);

  return (
    <section
      ref={sculptScopeRef}
      className="flex h-full min-h-0 scroll-pb-24 flex-col gap-3 overflow-y-auto overscroll-contain bg-canvas/35 px-3 pb-6 pt-2 text-sm [&>*]:shrink-0 sm:px-4 sm:pb-8 sm:pt-3"
      data-studio-hybrid-dcc-panel="true"
      data-workbench-mode={workbenchMode}
      aria-label={bt("정밀 3D 모델링 작업 공간", "Precision 3D modeling workspace")}
    >
      <div className="flex flex-col gap-2" data-studio-hybrid-dcc-topbar="true">
        <Studio3dModeSwitcher activeMode="dcc-modeler" className="-mx-3 -mt-2 sm:-mx-4 sm:-mt-3" />
        <StudioHybridDccModeTabs mode={workbenchMode} onChange={changeWorkbenchMode} />
        <div className="flex flex-wrap items-center gap-1.5">
          <StudioHybridDccFileTools model={fileTools} modelFileRef={fileRef} onModelFile={(file) => { void modelImport.open(file); }} />
          <StudioHybridDccNativeImportStatus model={modelImport} />
          {persistenceStatus && persistenceCopy ? (
            <span
              className={cn("inline-flex min-h-8 items-center rounded-full border px-2.5 py-1 text-xs font-medium", PERSISTENCE_TONE_CLASS[persistenceCopy.tone])}
              role="status"
              title={bt(persistenceCopy.detail[0], persistenceCopy.detail[1])}
              data-studio-hybrid-dcc-persistence={persistenceStatus}
              data-studio-hybrid-dcc-persistence-sequence={persistenceReceipt?.sequence}
              data-studio-hybrid-dcc-persistence-source-hash={persistenceReceipt?.sourceHash}
              data-studio-hybrid-dcc-persistence-document-state-hash={persistenceReceipt?.documentStateHash ?? undefined}
            >
              {bt(persistenceCopy.label[0], persistenceCopy.label[1])}
            </span>
          ) : null}
          <button
            type="button"
            className={TOPBAR_BUTTON_CLASS}
            disabled={busy || ws.session.undoStack.length === 0}
            aria-label={bt("마지막 3D 편집 되돌리기", "Undo the last 3D edit")}
            title={bt("되돌리기", "Undo")}
            onClick={() => {
              void run("되돌리기", () => {
                const workspace = workspaceUndo(ws);
                return {
                  workspace,
                  selection: workspaceReconcileSelectionAfterHistory(
                    workspace,
                    componentSelection,
                  ),
                };
              });
            }}
          >
            <Undo2 size={15} aria-hidden="true" />
            <span className="max-lg:sr-only">{bt("되돌리기", "Undo")}</span>
          </button>
          <button
            type="button"
            className={TOPBAR_BUTTON_CLASS}
            disabled={busy || ws.session.redoStack.length === 0}
            aria-label={bt("되돌린 3D 편집 다시 실행", "Redo the undone 3D edit")}
            title={bt("다시 실행", "Redo")}
            onClick={() => {
              void run("다시 실행", () => {
                const workspace = workspaceRedo(ws);
                return {
                  workspace,
                  selection: workspaceReconcileSelectionAfterHistory(
                    workspace,
                    componentSelection,
                  ),
                };
              });
            }}
          >
            <Redo2 size={15} aria-hidden="true" />
            <span className="max-lg:sr-only">{bt("다시 실행", "Redo")}</span>
          </button>
          <button
            type="button"
            className={cn(TOPBAR_BUTTON_CLASS, introVisible && "border-accent/60 text-accent")}
            aria-expanded={introVisible}
            aria-controls={introVisible ? introId : undefined}
            data-studio-hybrid-dcc-guide-toggle="true"
            onClick={() => setIntroPreference(!introVisible)}
          >
            <CircleHelp size={15} aria-hidden="true" />
            {bt("사용법", "How to use")}
          </button>
        </div>
      </div>

      {webglSupported === false ? <StudioHybridDccEnvironmentNotice onRecheck={recheckWebgl} /> : null}
      {onOpenInBackground3D && ws.session.state.materials ? <p role="note" className="text-xs leading-relaxed text-fg-2">{studioHybridDccToonHandoffNotice(bt)}</p> : null}

      <div
        className={cn(
          "grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,21rem)]",
          // 안내가 열린 첫 화면(무대 모드)에서는 아웃라이너를 뷰포트 아래로 내리고 뷰포트를
          // 전폭 주인공으로 넓힌다. 오브젝트가 생겨 안내가 물러나면 기존 3열 작업대 배치로 돌아간다.
          introVisible
            ? "xl:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)]"
            : "xl:grid-cols-[minmax(10.5rem,12.5rem)_minmax(0,1fr)_minmax(19rem,22rem)]",
        )}
        data-studio-hybrid-dcc-stage={introVisible ? "true" : undefined}
      >
        <div className={cn("order-1 min-w-0 lg:col-start-1 xl:row-start-1", introVisible ? "xl:col-start-1" : "xl:col-start-2")}>
          <StudioHybridDccViewport
            materialMode={workbenchMode === "material"} workbenchMode={workbenchMode} workspaceDocumentId={workspaceDocumentId}
            stage={introVisible}
            onEmptyStart={startFromIntro}
            workspace={ws}
            webglAvailable={webglSupported ?? undefined}
            componentSelection={componentSelection}
            editingDisabled={busy}
            onCommitAssetTransform={(assetId, transform) => {
              void run("오브젝트 변형", () => workspaceCommitObjectTransform(ws, assetId, transform));
            }}
            onComponentSelectionError={(message) => {
              setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.meshSelectFailed", { detail: message }, "메시 요소 선택 실패 · {detail}"));
            }}
            onComponentSelectionModeChange={changeComponentSelectionMode}
            onClearComponentSelection={clearMeshComponentSelection}
            onDuplicateSelected={() => {
              if (!busy) void run("오브젝트 복제", () => workspaceDuplicateActive(ws));
            }}
            onDeleteSelected={() => { if (!busy) void run("오브젝트 삭제", () => workspaceDeleteActive(ws)); }}
            onRunWorkspaceEdit={(label, edit, canCommit) => { if (!busy) void run(label, () => edit(ws, componentSelection), canCommit); }}
            onRunWorkspaceUvAtlas={createStudioHybridDccUvAtlasHost({ workspace: ws, selection: componentSelection, busy, generation: runGenerationRef.current, getGeneration: () => runGenerationRef.current, run })}
            onSelectAsset={selectWorkspaceAsset}
            onSelectComponent={selectMeshComponent}
            sculptGesture={workbenchMode === "sculpt" ? sculpt.controller : undefined}
            sculptPreview={sculpt.preview ?? undefined}
          />
        </div>

        <div
          className={cn(
            "order-2 grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[clamp(20rem,58dvh,42rem)] lg:grid-cols-1 lg:content-start lg:overflow-y-auto lg:overscroll-contain",
            introVisible ? "xl:col-start-2" : "xl:col-start-3",
          )}
        >
          {workbenchMode !== "material" && workbenchMode !== "shot" ? (
            <div className="min-w-0 md:col-span-2 lg:col-span-1">
              <StudioHybridDccPrimitiveBar
                busy={busy}
                hasActiveAsset={hasActiveAsset}
                onAddPrimitive={(kind, label) => { void run(label, () => workspaceAddStarterPrimitive(ws, kind)); }}
                onApplyRecipe={(id, label) => runModifier(label, () => workspaceApplyActiveModelingRecipe(ws, id))}
                onImportFile={(file) => { void modelImport.open(file); }}
              />
            </div>
          ) : null}
          <section
            className="rounded-2xl border border-line bg-panel p-3"
            aria-labelledby="studio-dcc-quick-tools-title"
            data-studio-hybrid-dcc-quick-tools="true"
          >
            <h3 id="studio-dcc-quick-tools-title" className="text-sm font-semibold text-fg [word-break:keep-all]">
              {bt(modeGuide.title[0], modeGuide.title[1])}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {bt(modeGuide.description[0], modeGuide.description[1])}
            </p>
            {workbenchMode === "sculpt" ? (
              <StudioHybridDccSculptTools
                model={sculpt}
                busy={busy}
                hasActiveAsset={hasActiveAsset}
                onAddSculptSphere={() => {
                  void run(bt("조형 구체 추가", "Add sculpt sphere"), () => workspaceAddStarterPrimitive(ws, "sculpt-sphere"));
                }}
                onSubdivideActive={() => {
                  void run(bt("1단계 세분화", "Subdivide +1"), () => workspaceSubdivideActive(ws, 1));
                }}
              />
            ) : null}
            <StudioHybridDccToolTiles
              mode={workbenchMode}
              tools={quickTools}
              busy={busy}
              hasActiveAsset={hasActiveAsset}
            />
          </section>

          <aside
            className="min-w-0 rounded-2xl border border-line bg-panel p-3"
            aria-label={bt("선택 정보", "Selection details")}
            data-studio-hybrid-dcc-inspector="true"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
              <h3 className="text-xs font-semibold text-fg-2">{bt("선택 정보", "Selection")}</h3>
              <span className="rounded-md bg-raised px-1.5 py-0.5 text-[0.6875rem] text-fg-3">
                {modeLabel(workbenchMode)}
              </span>
            </div>
            {activeRecord ? (
              <div className="space-y-3 pt-3">
                <div>
                  <p className="truncate text-sm font-semibold text-fg">{activeFriendlyName}</p>
                  <details
                    className="mt-1.5 rounded-lg border border-line/70 bg-canvas/40 px-2.5 py-1.5 text-[0.6875rem] text-fg-3"
                    data-testid="studio-hybrid-dcc-mesh-id-disclosure"
                  >
                    <summary className="cursor-pointer select-none font-medium text-fg-2 [word-break:keep-all]">
                      {bt("고급 메시 식별 정보", "Advanced mesh identifiers")}
                    </summary>
                    <dl className="mt-1.5 space-y-0.5 border-t border-line/50 pt-1.5 font-mono text-[0.65rem] tabular-nums">
                      <div className="flex justify-between gap-2"><dt className="text-fg-3">ID</dt><dd className="truncate text-fg-2">{activeRecord.assetId}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-fg-3">Hash</dt><dd className="truncate text-fg-2">{activeRecord.meshHash.slice(0, 18)}…</dd></div>
                    </dl>
                  </details>
                </div>
                <div
                  className="rounded-lg border border-accent/25 bg-accent-soft px-2.5 py-2 text-xs leading-relaxed text-fg-2"
                  data-studio-hybrid-dcc-component-selection-summary="true"
                >
                  <p className="font-semibold text-accent">
                    {componentSelection.mode === "object"
                      ? bt("오브젝트 편집", "Editing the object")
                      : formatI18nTemplate(
                        componentSelection.mode === "vertex"
                          ? bt("꼭짓점 {count}개 선택", "{count} vertices selected")
                          : componentSelection.mode === "edge"
                            ? bt("모서리 {count}개 선택", "{count} edges selected")
                            : bt("면 {count}개 선택", "{count} faces selected"),
                        { count: componentSelection.elementIds.length },
                      )}
                  </p>
                  <p className="mt-0.5 text-[0.6875rem] text-fg-3">
                    {componentSelection.mode === "object"
                      ? bt(
                        "위치, 회전, 크기를 바꾸거나 1·2·3 키로 점, 선, 면 편집을 시작하세요.",
                        "Move, rotate or scale it, or press 1, 2 or 3 to edit points, edges or faces.",
                      )
                      : bt(
                        "3D 화면에서 클릭해 선택해요. Shift 추가 · Ctrl 전환 · Alt 빼기",
                        "Click in the 3D view to select. Shift adds · Ctrl toggles · Alt removes",
                      )}
                  </p>
                </div>
                <StudioHybridDccSelectionMetrics
                  mesh={activeRecord.mesh}
                  revision={activeRecord.revision}
                  transform={activeTransform}
                />
                {activeTransform && componentSelection.mode === "object" ? (
                  <fieldset
                    key={`${activeRecord.assetId}:${ws.session.state.stateHash}`}
                    className="rounded-xl border border-line p-2.5"
                    disabled={busy}
                  >
                    <legend className="px-1 text-[0.6875rem] font-semibold text-fg-3">
                      {bt("위치 · 회전 · 크기", "Position · rotation · scale")}
                    </legend>
                    <p className="mb-2 text-[0.6875rem] leading-relaxed text-fg-3">
                      {bt(
                        "기즈모로 움직이거나 숫자를 입력하세요. Enter나 다른 칸으로 옮기면 되돌리기 한 번으로 저장돼요.",
                        "Drag the gizmo or type a number. Enter or moving focus saves it as one undo step.",
                      )}
                    </p>
                    {([
                      { key: "position", label: "위치", unit: "m", step: 0.1 },
                      { key: "rotationEulerRad", label: "회전", unit: "°", step: 1 },
                      { key: "scale", label: "크기", unit: "×", step: 0.1 },
                    ] as const).map((row) => (
                      <div key={row.key} className="mb-2 last:mb-0">
                        <div className="mb-1 flex items-center justify-between text-[0.6875rem] text-fg-3">
                          <span>{row.label}</span><span>{row.unit}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {(["X", "Y", "Z"] as const).map((axisLabel, axis) => {
                            const stored = activeTransform[row.key][axis]!;
                            const shown = row.key === "rotationEulerRad"
                              ? stored * 180 / Math.PI
                              : stored;
                            return (
                              <label key={axisLabel} className="relative">
                                <span className={cn(
                                  "absolute left-2 top-1/2 -translate-y-1/2 text-[0.625rem] font-bold",
                                  axisLabel === "X" ? "text-bad" : axisLabel === "Y" ? "text-good" : "text-accent",
                                )}>
                                  {axisLabel}
                                </span>
                                <input
                                  aria-label={`${row.label} ${axisLabel}`}
                                  type="number"
                                  step={row.step}
                                  defaultValue={Number(shown.toFixed(4))}
                                  className="min-h-11 w-full rounded-md border border-line bg-canvas pl-6 pr-1 text-right font-mono text-xs tabular-nums text-fg focus:border-accent focus:outline-none"
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") event.currentTarget.blur();
                                  }}
                                  onBlur={(event) => commitTransformComponent(
                                    row.key,
                                    axis as 0 | 1 | 2,
                                    event.currentTarget.value,
                                  )}
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </fieldset>
                ) : null}
                <div className="rounded-lg border border-line p-2 text-xs leading-relaxed text-fg-2">
                  <p>{bt("권리", "Rights")}: {activeRights ? `${activeRights.license} · ${activeRights.creator}` : bt("미확인", "Unverified")}</p>
                  <p>UV: {activeRecord.mesh.uvLayer ? bt("면 코너 UV", "Face-corner UVs") : bt("미생성", "None yet")}</p>
                  <p>
                    {bt("화면용 메시", "Display mesh")}: {activeRecord.renderCache
                      ? bt("비파괴 결과 표시 중", "Showing the non-destructive result")
                      : bt("원본 직접 표시", "Showing the original")}
                  </p>
                </div>
              </div>
            ) : (
              <p className="py-6 text-center text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                {bt(
                  "3D 화면이나 장면 목록에서 오브젝트를 고르면 크기·위치와 메시 정보를 보여 줘요.",
                  "Pick an object in the 3D view or the scene list to see its size, position and mesh details.",
                )}
              </p>
            )}
          </aside>
        </div>

        <aside
          className={cn(
            "order-3 min-w-0 rounded-2xl border border-line bg-panel p-2 lg:col-start-1 lg:row-start-2 xl:col-start-1",
            introVisible ? "xl:row-start-2" : "xl:row-start-1",
          )}
          aria-label={bt("장면 오브젝트 목록", "Scene object list")}
          data-studio-hybrid-dcc-outliner="true"
        >
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <h3 className="text-xs font-semibold text-fg-2">{bt("장면 오브젝트", "Scene objects")}</h3>
            <span className="text-[0.6875rem] tabular-nums text-fg-3">{authorityRecords.length}</span>
          </div>
          <div className={cn("space-y-1 overscroll-contain xl:overflow-y-auto", introVisible ? "xl:max-h-44" : "xl:max-h-[31rem]")}>
            {authorityRecords.length > 0 ? authorityRecords.map((record, recordIndex) => {
              const selected = record.assetId === ws.activeAssetId;
              const sharedObject = ws.bridge.set.objects.find(({ id }) => id === record.assetId);
              const visible = sharedObject?.visible !== false;
              return (
                <div
                  key={record.assetId}
                  className={selected
                    ? "flex min-h-11 w-full items-stretch rounded-lg border border-accent/45 bg-accent-soft text-accent"
                    : "flex min-h-11 w-full items-stretch rounded-lg border border-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg"}
                >
                  <button
                    type="button"
                    aria-pressed={selected}
                    disabled={busy}
                    className="min-h-11 min-w-0 flex-1 px-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                    onClick={() => selectWorkspaceAsset(record.assetId)}
                  >
                    <span className="block truncate text-xs font-medium">
                      {friendlyHybridDccAssetName(bt, record.assetId, recordIndex)}
                    </span>
                    <span className="block truncate text-[0.6875rem] tabular-nums text-fg-3">
                      {bt("버전", "rev")} {record.revision}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${record.assetId} ${visible ? bt("숨기기", "hide") : bt("보이기", "show")}`}
                    title={visible
                      ? bt("뷰포트에서 잠시 숨기기", "Hide in the viewport for now")
                      : bt("뷰포트에 다시 보이기", "Show in the viewport again")}
                    className="min-h-11 min-w-14 shrink-0 border-l border-current/15 px-2 text-[0.6875rem] font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-35"
                    onClick={() => {
                      try {
                        setWs(workspaceSetAssetVisibility(ws, record.assetId, !visible));
                        setLog(visible ? frozenStatus3Text("studio.frozenStatus3.hybrid.visibilityNowHidden", { asset: record.assetId }, "{asset} 숨김 · 원본은 그대로 보존돼요.") : frozenStatus3Text("studio.frozenStatus3.hybrid.visibilityNowShown", { asset: record.assetId }, "{asset} 표시 · 원본은 그대로 보존돼요."));
                      } catch (error) {
                        setLog(frozenStatus3Text("studio.frozenStatus3.hybrid.visibilityChangeFailed", { detail: error instanceof Error ? error.message : String(error) }, "표시 상태 변경 실패 · {detail}"));
                      }
                    }}
                  >
                    {visible ? bt("표시 중", "Shown") : bt("숨김", "Hidden")}
                  </button>
                </div>
              );
            }) : (
              <p className="rounded-lg border border-dashed border-line px-3 py-5 text-center text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                {bt(
                  "큐브나 세트를 만들면 편집할 수 있는 오브젝트가 여기에 나와요.",
                  "Objects you create appear here, ready to edit.",
                )}
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* 셸 재설계(웨이브 18): 안내는 뷰포트 무대 아래에 둔다. 첫 화면의 첫 시각 블록은
          언제나 3D 뷰포트이고, 안내는 시작 행동을 빈 무대 오버레이에도 실어 첫 화면에서
          바로 시작할 수 있게 한 뒤 본문 전체를 뷰포트 아래에서 이어서 제공한다. */}
      {introVisible ? (
        <StudioHybridDccIntro
          id={introId}
          busy={busy}
          layout="stage"
          onStart={startFromIntro}
          onDismiss={() => setIntroPreference(false)}
        />
      ) : null}

      {activeRecord ? (
        <StudioHybridDccModifierInspector
          stack={modifierStackView}
          busy={busy}
          error={modifierError}
          onAdd={(kind) => runModifier(
            `${kind} 변형 추가`,
            () => workspaceAddActiveModifier(ws, kind),
          )}
          onToggle={(modifierId) => runModifier(
            "변형 켜기·끄기",
            () => workspaceToggleActiveModifier(ws, modifierId),
          )}
          onMove={(modifierId, direction) => runModifier(
            "변형 순서 변경",
            () => workspaceMoveActiveModifier(ws, modifierId, direction),
          )}
          onRemove={(modifierId) => runModifier(
            "변형 삭제",
            () => workspaceRemoveActiveModifier(ws, modifierId),
          )}
          onPatch={(modifierId, patch) => runModifier(
            "변형 값 변경",
            () => workspacePatchActiveModifier(ws, modifierId, patch),
          )}
          onApply={() => runModifier(
            "변형을 원본 메시로 확정",
            () => workspaceApplyActiveModifierStack(ws),
          )}
        />
      ) : null}

      <StudioHybridDccExpertTools groups={expertToolGroups} busy={busy} hasActiveAsset={hasActiveAsset} />

      <footer className="sticky bottom-0 z-10 min-w-0 rounded-xl border border-line bg-panel px-3 py-2 shadow-lg [overflow-wrap:anywhere]">
        <p className="min-w-0 break-words text-xs text-fg [overflow-wrap:anywhere]" data-studio-hybrid-dcc-log="true" aria-live="polite">
          {busy ? bt("작업 처리 중… ", "Working… ") : ""}
          {webglSupported === false && log === defaultReadyLog
            ? bt(
                "3D 미리보기 대기 · 그래픽 가속(WebGL 2)이 꺼져 있어 3D 화면을 멈췄어요. 메시 데이터와 파일 가져오기는 안전해요.",
                "3D preview paused · WebGL 2 hardware acceleration is off. Mesh data and file imports remain safe.",
              )
            : log}
        </p>
        <p
          className="mt-1 min-w-0 break-words text-[0.6875rem] tabular-nums text-fg-3 [overflow-wrap:anywhere]"
          data-studio-hybrid-dcc-stats="true"
          data-studio-hybrid-dcc-state-hash={ws.session.state.stateHash}
          data-assets={Object.keys(ws.session.state.geometry.records).length}
          data-active={ws.activeAssetId ?? "none"}
          data-shots={ws.bridge.shots.length}
          data-ink={ws.bridge.artistCorrections.deltas.length}
          data-uv={activeRecord?.mesh.uvLayer ? "corner-uv" : ""}
          data-collab={ws.collab.peers.length}
          data-cloth-step={ws.clothStep}
          data-bom={ws.bom.lines.length}
          data-occt-tris={ws.lastOcct?.triangleCount ?? 0}
          data-occt-path={ws.lastOcct?.loadPath ?? ""}
          data-occt-op={ws.lastOcct?.operation ?? ""}
          data-dynatopo-faces={ws.lastDynatopo?.facesAfter ?? 0}
          data-retopo-faces={ws.lastRetopo?.facesAfter ?? 0}
        >
          {bt("오류", "Errors")} {diag.errorCount} · {bt("경고", "Warnings")} {diag.warningCount} · {bt("선택", "Selected")} {activeFriendlyName ?? bt("없음", "None")} · {bt("오브젝트", "Objects")} {authorityRecords.length} · {bt("컷", "Shots")} {ws.bridge.shots.length}
        </p>
      </footer>
    </section>
  );
}
