/**
 * Character Shaper — the mounted surface (`/studio/character`).
 *
 * It builds the existing poser runtime (`useStudioVrmPoserController`) and the Shaper binding in
 * the *same commit* as the dialog: the shell installs its key layer on mount and reads
 * `binding.busyReason` on its first render, so a Suspense boundary between controller and dialog
 * would leave the workshop keyboard-dead for a frame. The lazy boundary therefore lives outside
 * this component (`StudioThreeDPreviewPanelStack`), exactly as it does for `StudioVrmPoser`.
 *
 * 고급 편집 swaps the whole dialog for the legacy builder over the same host — no second scene, no
 * reload — and portals a "셰이퍼로 돌아가기" button *into* the legacy dialog element so the poser's
 * own Tab trap keeps it reachable.
 */

import { buildCharacterStageCast, createDefaultDuoSceneState, type CharacterShaperDuoSceneState } from "./character-sculpt-duo-scene";
import { groundSeatedStageLead } from "../../bg3d/studio-stage-seat-support";
import type { StudioCharacterStageCast } from "../../contracts/studio-character-stage-cast";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { characterDocumentHair } from "../application/character-sculpt-document-plan";
import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { withCharacterCutPresetHands } from "../runtime/character-finger-authoring-projection";
import { characterSurfaceInkSessionOutlineColor } from "../surface-ink/character-surface-ink-outline-color";
import { matchesCharacterSurfaceInkProjection } from "../surface-ink/character-surface-ink-three-mesh";
import { CharacterRuntimeThumbnailRecorder } from "../thumbnail/character-runtime-thumbnail-store";
import { useCharacterAuthoringInputs } from "../ui/use-character-authoring-inputs";
import { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import { CharacterPlatformWorkbench } from "../ui/CharacterPlatformWorkbench";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { isStudioFloorPropEntry, studioFloorPropId } from "../../contracts/studio-floor-prop";
import { inspectStudioShared3dCharacterCompatibility } from "../../workspace/studio-3d-character-compatibility-inspection";
import { StudioSurfaceErrorBoundary } from "../../workspace/StudioSurfaceErrorBoundary";
import { CharacterGraphicsGate } from "./CharacterGraphicsGate";
import { linkStudioVrmCapturedScene } from "../../vrm/studio-vrm-captured-scene";
import { preserveUneditedCutPose } from "../../vrm/studio-vrm-linked-cut-frame";
import { StudioVrmPoserViewport } from "../../vrm/StudioVrmPoserViewport";
import { StudioVrmPoserDialog } from "../../vrm/StudioVrmPoserDialog";
import { useStudioVrmPoserController } from "../../vrm/useStudioVrmPoserController";

import {
  buildCharacterLabTelemetryFromVrmSync,
  recordCharacterLabTelemetry,
} from "./character-lab-cross-labs-telemetry";
import { PerformanceGalleryModel, performanceGalleryModel } from "./character-performance-gallery";
import { ExpressionActor, hasOriginalExpressionLook, useExpressionActor } from "./character-expression-actor";
import { CharacterFaceRenderSourceBridge } from "./character-face-render-source";
import { canOrbitCharacterWithLeftMouse } from "./character-sculpt-camera-runtime";
import { applyCharacterSavedPose, type ApplyCharacterSavedPose } from "./character-saved-pose";
import { applyCharacterLibraryPart, applySavedAppearance, createCharacterVariantRequests, prepareCharacterOutfit, type RecallSavedAppearance } from "./character-saved-appearance";
import { characterVariantView, prepareSavedCharacterEdit } from "./character-saved-stage";
import { useCharacterHandItemCommand } from "./character-hand-item-command";
import { characterForgeMaterialKey, syncCharacterShaperMaterials } from "./character-sculpt-material-sync";
import {
  captureCharacterTone, DEFAULT_TOON_MATERIAL_SETTINGS, type ToonMaterialSettings,
} from "./character-toon-material-uniforms";
import { useCharacterShaperMaterialSettings } from "./character-sculpt-session-settings";
import { isCharacterShaperTypingTarget, pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { CharacterShaperSessionSettingsProvider } from "./CharacterSculptSessionSettingsProvider";
import { StudioCharacterShaperDialog } from "./StudioCharacterSculptDialog";
import { readStudioCharacterAssets, sceneUsesCharacterModel, type StudioCharacterAsset } from "./studio-character-asset-library";
import { useCharacterProjectFile, withCharacterProjectFileLock } from "./use-character-project-file";
import { useCharacterEditorExit } from "./use-character-editor-exit";
import { useLinkedCutCapture, type LinkedCutCaptureRequest } from "./use-linked-cut-capture";
import type { StudioCharacterCutRefreshScope } from "./studio-character-linked-cut-refresh";
import { useStudioCharacterAssets } from "./use-studio-character-assets";
import { useCharacterShaperBinding } from "./useCharacterSculptBinding";

import type { CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import type { CharacterShaperOutputTarget } from "./character-sculpt-ui-contract";
import { useApp } from "@/shared/lib/store";
import type { StudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";
import type { RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";

function furniturePlacementIssue(scene: StudioVrmSceneDocument, bt: ReturnType<typeof useBilingual>) {
  const { previewOmissions } = inspectStudioShared3dCharacterCompatibility(scene);
  if (!previewOmissions.length) return null;
  const actions = previewOmissions.map(({ code }) => {
    switch (code) {
      case "mannequin-material": return bt("‘중립 데생 인형 보기’를 꺼 주세요.", "Turn off Neutral drawing mannequin view.");
      case "physics": return bt("흔들림 물리에서 ‘물리 초기화’를 눌러 주세요.", "Reset hair and clothing physics.");
      case "rig-constraints": return bt("실시간 IK 고정점을 해제해 주세요.", "Release the live IK pins.");
      case "props": return bt("착용하거나 손에 든 소품을 확인하고 해제해 주세요.", "Check and remove equipped or held props.");
      case "scene-props": return bt("인물 편집기에 배치한 장면 소품을 빼 주세요.", "Remove scene props from the character editor.");
      case "wardrobe": return bt("옷장 레이어 변경을 되돌려 주세요.", "Undo the wardrobe layer changes.");
      case "costume": return bt("의상 조립 변경을 되돌려 주세요.", "Undo the costume changes.");
      case "avatar-forge": return bt("아바타 조형 변경을 되돌려 주세요.", "Undo the avatar sculpting changes.");
      case "surface-paint": return bt("표면 채색 변경을 되돌려 주세요.", "Undo the surface paint changes.");
    }
  });
  return [bt("가구와 함께 배치할 수 없어 원고를 변경하지 않았어요. 고급 편집에서 설정을 확인해 주세요.",
    "The character can’t be placed with furniture yet. The page is unchanged. Check Advanced editing."), ...actions].join(" ");
}

const RETURN_BUTTON_CLASS = cn(
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-accent/55 bg-panel/95 px-3 text-[0.75rem] font-semibold text-accent shadow-sm [word-break:keep-all]",
  "transition-colors hover:bg-accent-soft motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

export type StudioCharacterShaperProps = StudioVrmPoserProps & {
  readonly linkedCutCapture?: LinkedCutCaptureRequest & { readonly scope?: StudioCharacterCutRefreshScope };
  readonly stageReturn?: import("../../runtime-leaves/studio-character-stage-edit").CharacterStageReturn;
  readonly stageDestinations?: readonly { readonly id: string; readonly label: string }[];
  readonly onOpenBackground?: (src: string, destination?: string, cast?: StudioCharacterStageCast, floorPropId?: string) => void;
  readonly onInsertLtLayers?: import("../../lt-convert/studio-lt-raster-output").StudioLtInsertLayers;
  /** Hosts without a Studio document (the character landing) save files instead of inserting. */
  readonly outputTarget?: CharacterShaperOutputTarget;
  /**
   * 3D 화면을 그리다 실패하면(그래픽 가속 꺼짐·메모리 부족) 편집기 전체가 아니라 이 작업실만 닫고
   * 이유를 알린다. 이미 자체 복구 화면을 가진 호스트(소개 페이지의 단독 편집기)는 끈다.
   */
  readonly recoverFromRenderFailure?: boolean;
};

/**
 * 스튜디오 안에서 캐릭터 셰이퍼를 여는 표면. 렌더 실패는 [StudioSurfaceErrorBoundary]가 받아
 * 원고와 편집 기록을 그대로 둔 채 "계속 열 수 없어요" 안내와 다시 시도·닫기를 보인다.
 * 경계는 열림 여부와 상관없이 항상 같은 자리에 있어(트리 모양 불변) 닫혔다 다시 열어도 런타임 상태가 남는다.
 */
export function StudioCharacterShaper({ recoverFromRenderFailure = true, ...props }: StudioCharacterShaperProps) {
  const bt = useBilingual("StudioCharacterShaper");
  const surface = <CharacterGraphicsGate open={props.open} onClose={props.onClose}>
    {(admittedOpen) => <StudioCharacterShaperSurface {...props} open={admittedOpen} />}
  </CharacterGraphicsGate>;
  if (!recoverFromRenderFailure) return surface;
  return (
    <StudioSurfaceErrorBoundary
      surfaceLabel={bt("3D 캐릭터 작업실", "3D Character Studio")}
      detail={bt(
        "3D 화면을 그리는 중 문제가 생겨 3D 캐릭터 작업실만 닫았어요. 그래픽 가속(WebGL)이 꺼져 있거나 메모리가 부족하면 이렇게 될 수 있어요. 현재 원고와 편집 기록은 그대로 보존되어 있어요.",
        "Something went wrong while drawing the 3D view, so only 3D Character Studio was closed. This can happen when graphics acceleration (WebGL) is off or memory is low. Your page and edit history are untouched.",
      )}
      exitLabel={bt("원고로 돌아가기", "Back to the page")}
      retryLabel={bt("다시 시도", "Try again")}
      onExit={props.onClose}
      resetKey="character-shaper"
    >
      {surface}
    </StudioSurfaceErrorBoundary>
  );
}

function CharacterShaperMaterialSyncBridge({ h, onMaterial, interactive = true }: {
  readonly h: ReturnType<typeof useStudioVrmPoserController>;
  readonly onMaterial: (material: ToonMaterialSettings) => void;
  readonly interactive?: boolean;
}) {
  const { shaperMaterial, setShaperMaterial } = useCharacterShaperMaterialSettings();
  useLayoutEffect(() => onMaterial(shaperMaterial), [onMaterial, shaperMaterial]);
  const { vrm, captureRef, invalidateViewport } = h;
  const forgeMaterialKey = useMemo(() => characterForgeMaterialKey(h.avatarForgeState), [h.avatarForgeState]);
  useEffect(() => {
    const settle = syncCharacterShaperMaterials(vrm, () => captureRef?.current, shaperMaterial, invalidateViewport);
    // 늦게 붙은 파츠를 확인하되 이미 그린 화면과 같으면 다음 렌더를 요청하지 않는다.
    const raf = typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
      ? window.requestAnimationFrame(settle)
      : null;
    return () => {
      if (raf !== null && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(raf);
      }
    };
  }, [vrm, captureRef, invalidateViewport, shaperMaterial, h.captureSceneGeneration, h.vrmCanvasRecoveryGeneration,
    forgeMaterialKey, h.avatarForgeState?.authoring, h.proportionRigRevision,
    h.avatarForgeReferencePreviewActive, h.wardrobeState, h.wardrobeSurfaceReceipts, h.vrmPropItems, h.costumeState]);

  useEffect(() => {
    recordCharacterLabTelemetry(
      buildCharacterLabTelemetryFromVrmSync({
        material: shaperMaterial,
        vrmLoaded: Boolean(vrm),
        hasHumanoid: Boolean(vrm?.humanoid),
        hasExpressions: Boolean(vrm?.expressionManager),
        hasLookAt: Boolean(vrm?.lookAt),
        posePresetId: typeof h.activePoseId === "string" ? h.activePoseId : null,
      }),
    );
  }, [shaperMaterial, vrm, h.activePoseId]);

  // Space 단축키: 웹툰 툰 ↔ 모델링 입체 셰이더 즉시 전환
  useEffect(() => {
    if (!interactive) return;
    return pushCharacterShaperKeyLayer((event) => {
      if (
        event.key !== " "
        || event.code !== "Space"
        || event.repeat
        || event.isComposing
        || event.ctrlKey
        || event.metaKey
        || event.altKey
        || isCharacterShaperTypingTarget(event.target)
      ) return false;
      const target = event.target as HTMLElement | null;
      if (target && target.closest("button, a, [role='button'], [role='switch'], [role='checkbox']")) return false;
      event.preventDefault();
      setShaperMaterial((prev) => ({
        ...prev,
        shaderMode: prev.shaderMode === "modeling" ? "toon" : "modeling",
      }));
      return true;
    }, window);
  }, [interactive, setShaperMaterial]);

  return null;
}

function StudioCharacterShaperSurface({ outputTarget = "canvas", onInsertLtLayers, linkedCutCapture, onOpenBackground, stageReturn, stageDestinations, ...props }: Omit<StudioCharacterShaperProps, "recoverFromRenderFailure">) {
  const bt = useBilingual("StudioCharacterShaper");
  const { open } = props;
  const materialRef = useRef<ToonMaterialSettings>(DEFAULT_TOON_MATERIAL_SETTINGS);
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const origin = useMemo(() => ({ userId, authGeneration, scene: props.initialScene, src: props.initialDataUrl }),
    [userId, authGeneration, props.initialScene, props.initialDataUrl]);
  const [selection, setSelection] = useState<{
    origin: typeof origin; asset: StudioCharacterAsset | null;
    copiedMaterial?: ToonMaterialSettings;
  }>();
  const selected = selection?.origin === origin ? selection.asset : undefined;
  const copiedMaterial = selected ? selection?.copiedMaterial : undefined;
  const setSelected = (asset: StudioCharacterAsset | null, action?: "save-as") => setSelection({
    origin, asset, ...(action === "save-as" ? { copiedMaterial: materialRef.current } : {}),
  });
  // 캡처가 PNG 인코딩을 기다리는 동안 같은 모델의 다른 캐릭터나 다른 컷이 열릴 수 있다.
  const job = linkedCutCapture?.onFailure;
  const captureScope = useMemo(() => ({ open, origin, selected, job }), [open, origin, selected, job]);
  const place = useRef<{
    scope: typeof captureScope; insert: StudioVrmPoserProps["onInsert"];
    owner: ReturnType<typeof useCharacterPlatformWorkbench>["authoring"]["authority"];
    model: ReturnType<typeof useStudioVrmPoserController>["vrm"];
    switching: boolean;
  } | null>(null);
  const pending = useRef<typeof captureScope | null>(null);
  const accepted = useRef(new WeakSet<object>());
  const onInsert = useCallback<StudioVrmPoserProps["onInsert"]>(async result => {
    if (place.current?.scope !== captureScope || pending.current === captureScope || accepted.current.has(result)) return false;
    pending.current = captureScope;
    try {
      return await place.current.insert(result);
    } finally {
      if (pending.current === captureScope) pending.current = null;
    }
  }, [captureScope]);
  // 원고가 이미 배치를 수락한 뒤의 자동 닫기는 기존 onClose로 바로 이어 간다.
  const exit = useRef<(() => void) | null>(null);
  const requestClose = useCallback(() => exit.current?.(), []);
  const h = useStudioVrmPoserController(open ? { ...props, onInsert } : props, linkedCutCapture ? undefined : requestClose);
  const models: readonly VrmLibraryEntry[] = Array.isArray(h.libraryEntries) ? h.libraryEntries : [];
  const activeModel = models.find(entry => entry.id === h.activeModelId);
  const placement = props.initialScene && sceneUsesCharacterModel(props.initialScene.model, activeModel) ? props.initialScene : undefined;
  const documentId = selected === undefined ? placement?.characterDocumentId
    : selected && selected.modelId === h.activeModelId ? selected.documentId : undefined;
  const [advanced, setAdvanced] = useState(false);
  const initialMaterial = useMemo(() => {
    if (copiedMaterial && captureScope.selected?.modelId === h.activeModelId) return { ...copiedMaterial };
    const drawing = captureScope.open && h.activeModelId && placement?.characterDocumentId === documentId
      ? placement?.characterDrawing : undefined;
    return {
      ...DEFAULT_TOON_MATERIAL_SETTINGS,
      ...(drawing?.tone ?? { outlineColorHex: drawing?.outline ?? null }),
    };
  }, [captureScope, copiedMaterial, documentId, h.activeModelId, placement]);
  const [outline, setOutline] = useState(() => characterSurfaceInkSessionOutlineColor(initialMaterial));
  // 굵기·음영 슬라이더 중에는 작업실 전체를 다시 그리지 않고 펜선이 읽는 색만 구독한다.
  const onMaterial = useCallback((value: ToonMaterialSettings) => {
    materialRef.current = value;
    setOutline(characterSurfaceInkSessionOutlineColor(value));
  }, []);
  const runtimeBinding = useCharacterShaperBinding(h, { runtimeOnly: true });
  // 전체 갱신에서만 원본 그림으로 바꾼다. 부위별 갱신에는 컷의 펜선과 눈 설정이 필요하다.
  const capturePart = linkedCutCapture?.scope === "appearance" ? undefined : linkedCutCapture?.scope;
  const initialPlacement = useMemo(() => {
    if (!placement || placement.characterDocumentId !== documentId) return;
    if (!linkedCutCapture || capturePart || !placement.characterDrawing) return placement;
    const { characterDrawing: _previous, ...current } = placement;
    return current;
  }, [placement, documentId, linkedCutCapture, capturePart]);
  const controller = useCharacterPlatformWorkbench(h, runtimeBinding, {
    // 장면에서 편집할 때는 원본과 배경을 확인한 뒤 승인된 캡처에서만 문서를 저장한다.
    documentAuthority: true, legacyEditing: advanced, readOnlyCapture: Boolean(linkedCutCapture || stageReturn), documentId,
    placementScene: initialPlacement, surfaceInkOutline: outline,
    capturePart: capturePart === "outfit"
      ? { part: "outfit", prepareOutfit: (cut, saved) => prepareCharacterOutfit(h, cut, saved) }
      : capturePart ? { part: capturePart } : undefined,
  });
  const linked = useLinkedCutCapture({ request: linkedCutCapture, scene: props.initialScene, src: props.initialDataUrl, documentId, h, controller });
  const assets = useStudioCharacterAssets(h, controller.authoring, documentId, setSelected, open);
  const deliver = props.onInsert;
  const { admitOutput } = linked;
  const authoring = controller.authoring.authority;
  const groomReady = controller.groom?.status === "ready" && !controller.groom.skippedGuideCount;
  const originalHair = runtimeBinding.profile.originalHairColors?.dominantMaterial ?? null;
  // 손의 장착 대기부터 원고 반영까지 같은 편집본만 허용한다. 컷의 포즈 수정 번호는 보관함 원본과 다를 수 있다.
  const beginCapture = useCallback((host: typeof h) => {
    const document = authoring.getSnapshot().document, session = authoring.documentSession;
    const material = materialRef.current, model = host.vrm;
    const generation = host.insertCaptureGenerationRef?.current, request = host.captureRequestRef?.current;
    const current = () => {
      const live = place.current;
      const account = useApp.getState();
      const snapshot = authoring.getSnapshot();
      return live?.scope === captureScope && !live.switching && live.owner === authoring && live.model === model
        && account.userId === captureScope.origin.userId && account.authGeneration === captureScope.origin.authGeneration
        && authoring.documentSession === session && snapshot.document === document && !snapshot.previewDocument
        && materialRef.current === material && host.insertCaptureGenerationRef?.current === generation
        && host.captureRequestRef?.current === request && !host.insertCaptureAbortRef?.current?.signal.aborted;
    };
    return { document, material, generation, current, delivered: false };
  }, [authoring, captureScope]);
  const capture = useRef<ReturnType<typeof beginCapture> | null>(null);
  useLayoutEffect(() => {
    if (!h.isCapturing && !h.insertPreparationMessage) capture.current = null;
    else if (!capture.current || capture.current.generation !== h.insertCaptureGenerationRef?.current) capture.current = beginCapture(h);
  }, [beginCapture, h]);
  useLayoutEffect(() => {
    place.current = { scope: captureScope, owner: authoring, model: h.vrm, switching: Boolean(documentId && assets.busy), insert: async result => {
      const receipt = capture.current ?? beginCapture(h);
      const { document, material, current } = receipt;
      if (receipt.delivered || !current()) return false;
      if (!groomReady && document.groom.groups.some(group => group.visible && group.guides.length)) {
        throw new Error(bt("헤어 가닥에서 가닥이 모두 보이는지 확인한 뒤 다시 시도해 주세요.",
          "Check that all hair guides are visible in the hair editor, then try again."));
      }
      const cut = withCharacterCutPresetHands(result.scene, document, !props.initialScene && !props.initialDataUrl);
      const captured = attachCharacterDrawing(cut, document, documentId, {
        originalHair, outline: characterSurfaceInkSessionOutlineColor(material), tone: captureCharacterTone(material),
      }, bt);
      if (h.vrm && !matchesCharacterSurfaceInkProjection(h.vrm.scene, document.surfaceInk, document.model.assetId)) {
        throw new Error(bt("모델 표면과 맞지 않는 3D 펜선이 있어요. 펜선에서 해당 획을 수정하거나 숨긴 뒤 다시 시도해 주세요.",
          "Some 3D strokes no longer match the model. Edit or hide them in 3D ink, then try again."));
      }
      const commit: StudioVrmPoserProps["onInsert"] = async output => {
        const id = output.scene.characterDocumentId;
        if (!id || (documentId && id !== documentId) || !current() || receipt.delivered) return false;
        // assets.insert는 원본을 저장한 뒤에만 여기로 온다. 연결 컷 새로 고침은 저장 없이 바로 들어온다.
        const sourceSaved = !linkedCutCapture && outputTarget === "canvas";
        const placementError = (detail: string) => new Error(sourceSaved
          ? `${bt("캐릭터 원본은 저장했지만 컷에 반영하지 못했어요.", "The character was saved, but the cut was not updated.")} ${detail}`
          : detail);
        const issue = stageReturn?.check(output.scene, id);
        if (issue) throw placementError(issue);
        let applied: boolean | void;
        try {
          // 원고가 동기적으로 컷을 교체하면 다음 렌더에 새 장면이 들어온다. 그전에 같은 요청의 승인을 마친다.
          const response = deliver(output);
          applied = typeof response === "object" ? await response : response;
        } catch (cause) {
          if (!sourceSaved) throw cause;
          if (!current()) return false;
          throw new Error(bt("캐릭터 원본을 저장했어요. 원고에서 컷에 반영됐는지 확인해 주세요.",
            "The character was saved. Check the page to see whether the cut was updated."), { cause });
        }
        if (applied === false) {
          if (!sourceSaved || !current()) return false;
          throw placementError(bt("컷과 편집 권한을 확인한 뒤 다시 시도해 주세요.",
            "Check the cut and your editing permissions, then try again."));
        }
        // 수락된 PNG를 다시 보내지 않고, 배치 중에 새로 열린 편집기는 닫지 않는다.
        receipt.delivered = true;
        accepted.current.add(result);
        const live = place.current?.scope;
        const created = !documentId && live?.origin === captureScope.origin && live.selected?.documentId === id;
        return current() || created ? applied : false;
      };
      if (!linkedCutCapture) {
        const scene = placement && documentId && placement.characterDocumentId === documentId
          ? preserveUneditedCutPose(placement, captured) : captured;
        const issue = stageReturn?.check(scene, documentId);
        if (issue) throw new Error(issue);
        return assets.insert({ ...result, scene }, commit);
      }
      if (!await admitOutput() || !current()) return false;
      const scene = linkStudioVrmCapturedScene(captured, linkedCutCapture.documentId);
      return scene ? commit({ ...result, scene }) : false;
    } };
    return () => { place.current = null; };
  }, [admitOutput, assets, authoring, beginCapture, bt, captureScope, deliver, documentId, groomReady, linkedCutCapture,
    h, originalHair, outputTarget, placement, props.initialScene, props.initialDataUrl, stageReturn]);
  // 프로젝트 파일 열기는 다른 모델로 바꿀 수 있으므로 캐릭터 자산 선택을 먼저 푼다(모델 바꾸기와 같은 규칙).
  // 열지 못하면(모델을 찾지 못함 등) 풀었던 선택과 컷 연결을 되돌린다.
  const projectFile = useCharacterProjectFile({ h, controller, onBeforeOpen: () => {
    const previous = selection;
    setSelected(null);
    return () => setSelection(previous);
  } });
  // 열기·저장이 도는 동안에는 라이브러리·에셋·요약 바 모델 선택·편집을 잠근다. 공유 저작 도구도 같은 바인딩을 본다.
  const binding = withCharacterProjectFileLock(controller.binding, projectFile.busyReason);
  useCharacterEditorExit(exit, {
    open, h, authoring: controller.authoring, scope: captureScope, account: origin, placement: initialPlacement,
    returning: Boolean(stageReturn), switching: Boolean(assets.busy || projectFile.busyReason), onClose: props.onClose,
  });
  // 다른 자산을 여는 일반 경로는 선택 전에 현재 문서를 저장한다. 장면 편집 도중에는 그 경로로 우회하지 않는다.
  const rejectSourceChange = () => {
    h.setError(bt("장면에서는 선택한 원본만 편집할 수 있어요. 다른 캐릭터는 작업실에서 따로 열어 주세요.",
      "Only the selected character can be edited here. Open other characters separately in Character Studio."));
    return false;
  };
  const refuse = () => Promise.resolve(rejectSourceChange());
  const stageControls = stageReturn ? {
    loadModelFromLibraryEntry: rejectSourceChange, handleSampleLoad: rejectSourceChange,
    handleFileChange: async () => { rejectSourceChange(); }, handleGeneratedVrmFile: refuse,
    handleDeleteEntry: async () => { rejectSourceChange(); },
  } : undefined;
  const workbenchController = stageReturn ? { ...controller, binding, authoring: {
    ...controller.authoring, importJson: refuse, saveNow: async () => {
      h.setError(bt("‘저장하고 장면으로 돌아가기’로 원고에 반영해 주세요.", "Use Save and return to scene to update the page."));
      return false;
    },
  } } : binding === controller.binding ? controller : { ...controller, binding };
  const cutFingers = placement && documentId && placement.characterDocumentId === documentId
    ? placement.pose.fingerOverrides : undefined;
  const inputHost = useCharacterAuthoringInputs(h, controller.authoring, !advanced, cutFingers);
  // 카드에는 확정된 헤어를 표시하고 드래그 중인 모양은 편집 뷰에만 반영한다.
  const committedDocument = (controller.authoring.snapshot ?? controller.authoring.authority.getSnapshot()).document;
  const thumbnailHair = useMemo(() => characterDocumentHair(committedDocument), [committedDocument]);
  const expressionModel = typeof h.activeModelId === "string" ? h.activeModelId : null;
  const expressionVrm = h.status === "ready" && binding.profile.status === "ready"
    && binding.profile.modelId === expressionModel && !controller.hostRuntime.error ? h.vrm ?? null : null;
  const expressions = binding.profile.expressions;
  const originalExpressionLook = Boolean(expressionVrm && controller.authoring.hydrated && expressions.length
    && hasOriginalExpressionLook(binding.snapshot)
    && !committedDocument.groom.groups.some(group => group.visible && group.guides.length));
  const expressionActor = useExpressionActor({
    vrm: expressionVrm, modelId: expressionModel, original: originalExpressionLook, expressions,
  });
  // 작업실 탭을 옮겨도 구성은 남기되 다른 원고나 원본 모델로 넘기지 않는다.
  const [ensemble, setEnsemble] = useState<{
    scope: typeof captureScope; modelId: string; state: CharacterShaperDuoSceneState;
  }>();
  const modelId = activeModel?.id;
  if (ensemble && (ensemble.scope !== captureScope || ensemble.modelId !== modelId)) setEnsemble(undefined);
  const castSetup = onOpenBackground && outputTarget === "canvas" && !linkedCutCapture && modelId ? {
    owner: captureScope,
    state: ensemble?.scope === captureScope && ensemble.modelId === modelId ? ensemble.state : createDefaultDuoSceneState(modelId),
    update: (state: CharacterShaperDuoSceneState) => setEnsemble({ scope: captureScope, modelId, state }),
  } : undefined;
  const cast = castSetup?.state.enabled ? buildCharacterStageCast(castSetup.state) : undefined;
  const applySavedPose: ApplyCharacterSavedPose = (pose, scope, label, percent) => {
    if (!open || advanced || linkedCutCapture || binding.busyReason || binding.compareActive || binding.previewEntryId) {
      return { ok: false, reason: "busy" };
    }
    return applyCharacterSavedPose(inputHost, controller.authoring, binding.profile.expressions, pose, scope, label, percent);
  };
  const [variantRequests] = useState(createCharacterVariantRequests);
  const variantSession = authoring.documentSession;
  const partContext = {
    captureScope, assets, binding, inputHost, owner: controller.authoring, groomSupported: Boolean(controller.groom?.supported),
    ready: open && !advanced && !linkedCutCapture && !projectFile.busyReason && !projectFile.review
      && !assets.busy && !assets.error && controller.authoring.hydrated && h.status === "ready"
      && !controller.hostRuntime?.pending && !controller.hostRuntime?.error && !h.idleAnimation && !h.insertPreparationMessage,
  };
  const liveParts = useRef(partContext);
  useLayoutEffect(() => { liveParts.current = partContext; });
  const applyPart: NonNullable<CharacterAssetLibraryActions["applyPart"]> = async (asset, part, signal) => {
    const { userId, authGeneration } = useApp.getState();
    const document = authoring.getSnapshot().document;
    const current = () => {
      const account = useApp.getState();
      const live = liveParts.current;
      const snapshot = authoring.getSnapshot();
      return !signal.aborted && live.ready && account.userId === userId && account.authGeneration === authGeneration
        && live.captureScope === captureScope && live.owner.authority === authoring && authoring.documentSession === variantSession
        && live.assets.entries === assets.entries && assets.entries.includes(asset)
        && live.inputHost.vrm === inputHost.vrm && live.inputHost.activeModelId === asset.modelId
        && document.documentId !== asset.documentId && snapshot.document === document && !snapshot.previewDocument;
    };
    if (!current() || !variantRequests.start(signal)) return "busy";
    const finish = () => variantRequests.finish(signal);
    signal.addEventListener("abort", finish, { once: true });
    try {
      // 열린 목록과 실제 계정의 목록이 모두 같은 원고를 가리켜야 한다. 원본 전환·저장은 호출하지 않는다.
      const listed = async () => {
        const list = await readStudioCharacterAssets();
        return list.length === assets.entries.length && list.filter(entry => entry.documentId === asset.documentId).length === 1
          && list.every((entry, index) => {
            const shown = assets.entries[index];
            return shown?.documentId === entry.documentId && shown.modelId === entry.modelId && shown.name === entry.name;
          });
      };
      if (!await listed() || !current()) return "unavailable";
      const source = await getCharacterDocumentV3Repository().load(asset.documentId);
      if (!source || !current() || !await listed() || !current()) return "unavailable";
      const live = liveParts.current;
      const label = part === "hair" ? bt("다른 원고의 머리 적용", "Apply hair from another character")
        : bt("다른 원고의 의상 적용", "Apply outfit from another character");
      return applyCharacterLibraryPart(live.inputHost, live.owner, live.binding, asset, source, label, part, live.groomSupported);
    } catch {
      return "unavailable";
    } finally {
      signal.removeEventListener("abort", finish);
      finish();
    }
  };
  const dialogAssets: CharacterAssetLibraryActions = {
    ...assets, ...(stageReturn ? { select: refuse, create: refuse } : {}),
    ...(modelId && !linkedCutCapture ? { partModelId: modelId, applyPart } : {}),
  };
  const variantProps = useRef(characterVariantView(h, variantSession));
  useLayoutEffect(() => {
    variantProps.current = characterVariantView(h, variantSession);
  }, [variantSession, h]);
  const changeHandItem = useCharacterHandItemCommand(inputHost, controller.authoring, binding, variantProps, variantRequests,
    open && !advanced && !linkedCutCapture);
  const recallAppearance: RecallSavedAppearance = (name, source, scope) => {
    if (!open || advanced || linkedCutCapture || projectFile.busyReason || variantRequests.pending) return "busy";
    const label = scope === "hair" ? bt("저장한 헤어 적용", "Apply saved hair")
      : scope === "outfit" ? bt("저장한 의상 적용", "Apply saved outfit")
      : bt("저장한 외형 적용", "Apply saved appearance");
    return applySavedAppearance(inputHost, controller.authoring, binding, name, source, label, scope, controller.groom.supported);
  };
  // 새 장면의 가구를 인물 원고에 장착하지 않는다. 원고가 캡처를 수락한 순간에만 배치 요청을 전달한다.
  const onPlaceWithProp = onOpenBackground && open && outputTarget === "canvas" && !stageReturn && !linkedCutCapture
    && !castSetup?.state.enabled && activeModel && h.vrm?.scene && h.status === "ready" && controller.authoring.hydrated
    && !h.vrmCreativeReadOnly && !binding.busyReason && !binding.compareActive && !binding.previewEntryId
    && !projectFile.busyReason && !projectFile.review && !variantRequests.pending && !h.webcamActive && !h.idleAnimation
    && !h.isCapturing && !h.insertPreparationMessage && !h.isSharingPose && !h.isThumbnailCapturing
    && typeof h.handleInsertForBackground === "function"
    ? (entryId: string) => {
      if (!isStudioFloorPropEntry(entryId) || h.vrmPropItems.some(({ propId }: { propId: string }) => studioFloorPropId(propId) === entryId)) return;
      void h.handleInsertForBackground(
        src => onOpenBackground(src, undefined, undefined, entryId),
        scene => furniturePlacementIssue(scene, bt),
      );
    }
    : undefined;
  const variantHost = {
    ...inputHost,
    onClose: requestClose,
    changeHandItem, onPlaceWithProp,
    onLinkedCutPropStatus: linked.onLinkedCutPropStatus,
    propFileFailures: linked.propFileFailures,
    variantRequests,
    recallAppearance,
    appearanceSaving: controller.authoring.persistenceStatus === "saving",
    applyCharacterSavedPose: applySavedPose,
    openSavedPoseTools: (query: string) => {
      if (!open || advanced || linkedCutCapture || binding.busyReason || binding.compareActive || binding.previewEntryId) return;
      binding.cancelPreview?.();
      h.handlePanelTabChange("pose");
      h.setPoseBucket("all");
      h.setPoseQuery(query);
      setAdvanced(true);
    },
    castSetup,
    returningToStage: Boolean(stageReturn),
    stageEditFocus: stageReturn?.focus,
    stageDestinations: cast ? [] : stageDestinations,
    handlePlaceInBackground: onOpenBackground && outputTarget === "canvas" && !linkedCutCapture
      && typeof h.handleInsertForBackground === "function"
      ? (destination?: string) => {
        const stageCast = cast && !destination ? groundSeatedStageLead(cast, h.vrm?.scene) : undefined;
        return h.handleInsertForBackground((src: string) => {
          if (stageCast) onOpenBackground(src, undefined, stageCast);
          else onOpenBackground(src, destination);
        });
      }
      : undefined,
    thumbnailHair: controller.authoring.hydrated ? thumbnailHair : undefined,
    loadModelFromLibraryEntry: (entry: VrmLibraryEntry) => {
      // 프로젝트 파일 작업이 쓰고 있는 모델을 바꾸지 않는다(복원·저장이 다른 캐릭터에 섞이지 않게).
      if (projectFile.busyReason) return false;
      setSelected(null);
      return h.loadModelFromLibraryEntry(entry);
    },
    vrmCreativeReadOnly: inputHost.vrmCreativeReadOnly || !controller.authoring.hydrated,
    handleSaveFullLocal: () => controller.authoring.hydrated && h.handleSaveFullLocal(controller.authoring.exportJson()),
    handleLoadFullLocal: (name: string) => {
      const variant = h.savedFullStates?.[name];
      // 고급 전용 저장본에는 원고가 없다. 고급 편집기의 장면·카메라 복원을 그대로 사용한다.
      if (advanced && variant && variant.characterDocumentV3 === undefined) return h.handleLoadFullLocal(name);
      if (projectFile.busyReason || !variant || !controller.authoring.hydrated || (variant.modelId && variant.modelId !== h.activeModelId)) return false;
      if (variant.characterDocumentV3 !== undefined) {
        if (stageReturn) return rejectSourceChange();
        if (typeof variant.characterDocumentV3 !== "string" || !open || linkedCutCapture || h.status !== "ready" || !h.vrm || h.vrmCreativeReadOnly
          || authoring.documentSession !== variantSession
          || (h.savedFullStatesRef && h.savedFullStatesRef.current[name] !== variant)
          || (h.vrmRef && h.vrmRef.current !== h.vrm)
          || (h.activeModelIdRef && h.activeModelIdRef.current !== h.activeModelId)) return false;
        const edit = prepareSavedCharacterEdit(h, variant, variantProps, variantSession);
        return edit !== false && controller.authoring.importJson(variant.characterDocumentV3, edit);
      }
      if (h.handleLoadFullLocal(name) !== true) return false;
      setAdvanced(true);
      return true;
    },
    ...stageControls,
  };
  const cancelPreview = binding.cancelPreview;
  const [advancedRoot, setAdvancedRoot] = useState<HTMLElement | null>(null);
  const dialogRef = h.dialogRef as RefObject<HTMLElement | null> | undefined;

  useEffect(() => {
    if (!open) {
      setSelection(undefined);
      cancelPreview?.();
      setAdvanced(false);
    }
  }, [cancelPreview, open]);

  // The legacy dialog owns the element; read it after its commit so the return button can be
  // portaled inside the poser's focus trap.
  useEffect(() => {
    if (!advanced) {
      setAdvancedRoot(null);
      return;
    }
    setAdvancedRoot(
      dialogRef?.current?.querySelector<HTMLElement>('[data-studio-vrm-return-slot="true"]')
      ?? dialogRef?.current
      ?? null,
    );
  }, [advanced, dialogRef]);

  if (!open) return null;
  if (linkedCutCapture) return (
    <CharacterShaperSessionSettingsProvider initialMaterial={initialMaterial} gazeAvailable={false} locked>
      <CharacterShaperMaterialSyncBridge h={h} onMaterial={onMaterial} interactive={false} />
      <div inert aria-hidden className="pointer-events-none fixed inset-0 -z-10 grid">
        <StudioVrmPoserViewport h={{ ...h, onLinkedCutPropStatus: linked.onLinkedCutPropStatus, onLinkedCutWardrobeStatus: linked.onLinkedCutWardrobeStatus }} presentation="shaper" />
      </div>
    </CharacterShaperSessionSettingsProvider>
  );

  return (
    <CharacterShaperSessionSettingsProvider modelId={binding.profile.modelId} gazeAvailable={Boolean(h.vrm?.lookAt) && !h.webcamActive}
      initialMaterial={initialMaterial}
      primaryMouseOrbit={canOrbitCharacterWithLeftMouse(h, controller.surfaceInk?.active)}
      locked={advanced || Boolean(h.isCapturing || h.isSharingPose || h.isThumbnailCapturing)}>
      <CharacterShaperMaterialSyncBridge h={h} onMaterial={onMaterial} interactive={!h.isCapturing} />
      {advanced ? (
        <>
          <StudioVrmPoserDialog h={{ ...h, ...stageControls, onClose: requestClose, onPlaceWithProp, documentLockedBonesRef: inputHost.documentLockedBonesRef,
            handleLoadFullLocal: variantHost.handleLoadFullLocal }} />
          {advancedRoot
            ? createPortal(
                <button
                  type="button"
                  data-character-shaper-return="true"
                  aria-label={bt("기본 편집으로 돌아가기", "Back to basic editing")}
                  onClick={() => setAdvanced(false)}
                  className={RETURN_BUTTON_CLASS}
                >
                  <ArrowLeft size={15} aria-hidden />
                  <span data-studio-vrm-return-long>{bt("기본 편집으로 돌아가기", "Back to basic editing")}</span>
                  <span data-studio-vrm-return-short className="hidden">{bt("기본 편집", "Basic")}</span>
                </button>,
                advancedRoot,
              )
            : null}
        </>
      ) : (
        <PerformanceGalleryModel.Provider value={h.status === "ready" ? performanceGalleryModel(activeModel) : null}>
          <ExpressionActor.Provider value={expressionActor}>
            <StudioCharacterShaperDialog assets={dialogAssets} onInsertLtLayers={onInsertLtLayers} h={variantHost} binding={binding} outputTarget={outputTarget} onOpenAdvanced={() => setAdvanced(true)} projectFile={stageReturn ? undefined : projectFile} />
          </ExpressionActor.Provider>
          <CharacterRuntimeThumbnailRecorder h={h} binding={binding} documentId={stageReturn ? undefined : documentId}
            readDrawing={() => {
              if (!controller.authoring.hydrated || controller.surfaceInk?.inProgress) return null;
              const { document, previewDocument } = authoring.getSnapshot();
              if (previewDocument || (!groomReady && document.groom.groups.some(group => group.visible && group.guides.length))) return null;
              return document;
            }} />
          <CharacterFaceRenderSourceBridge h={h} binding={binding} hydrated={controller.authoring.hydrated} hostRuntime={controller.hostRuntime} />
          <CharacterPlatformWorkbench h={inputHost} binding={binding} controller={workbenchController} />
        </PerformanceGalleryModel.Provider>
      )}
    </CharacterShaperSessionSettingsProvider>
  );
}
