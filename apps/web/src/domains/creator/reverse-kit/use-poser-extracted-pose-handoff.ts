/**
 * `/studio/poser` 역추출 3D 포즈(`?refPose=`) 자동 적용 및 저장 포즈 프리셋 전체 복원 훅.
 *
 * `StudioPoserPage.tsx` 줄 수 예산을 지키면서 온디바이스 MediaPipe 추출 포즈 핸드오프와
 * 체형·표정·조명·손 파지·카메라 프리셋 복원 책임을 한곳에 모은다.
 */

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { MultiHandGripPresetId } from "../bg3d/studio-head-guide-and-hand-sync";
import type { LightingMoodId } from "../scene-3d/multi-actor-stage-types";
import { resolveTimeOfDayFromLightingMood } from "../scene-3d/poser-photo-presets";
import type {
  Studio3dQuickPoseHandle,
  StudioMannequinApplyBody,
} from "../scene-3d/poser/studio-mannequin-poser-contracts";
import {
  HAND_GRIP_QUICK_PRESETS,
  resolveHandGripQuickPreset,
  type HandGripQuickPresetId,
  type QuickExpressionPresetId,
} from "../scene-3d/studio-3d-tactile-pose-controls";
import { getProductStudioMannequinStateSqliteRepository } from "../scene-3d/studio-mannequin-bg3d-preset-sqlite-repository";
import {
  STUDIO_MANNEQUIN_BODY_PRESETS,
  STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  clampStudioMannequinBodyParams,
  type StudioMannequinBodyParams,
  type StudioMannequinBodyPresetId,
} from "../scene-3d/studio-mannequin-model";
import {
  canonicalizeStudioMannequinHands,
  canonicalizeStudioMannequinRigState,
  normalizeStudioMannequinPose,
  type StudioMannequinPersistentState,
} from "../scene-3d/studio-mannequin-poses";
import type { StudioMannequinCameraRequest } from "../scene-3d/studio-mannequin-poser-panel-contract";
import { readStudioPoseAccount, StudioPoseRowConflict } from "../workspace/studio-private-pose-row";
import type { ExtractedPoseMetadata } from "./reverse-cut-pose-extractor";
import {
  consumeRefPoseOverlay,
  deleteUserPosePreset,
  isStoredUserPosePresetCurrent,
  listUserPosePresets,
  saveUserPosePreset,
  type RefPoseOverlayPayload,
  type UserPosePresetRecord,
} from "./user-pose-preset-store";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";

const VALID_EXPRESSIONS: ReadonlySet<QuickExpressionPresetId> = new Set([
  "calm",
  "smile",
  "angry",
  "sad",
  "surprise",
]);

const VALID_LIGHTING_MOODS: ReadonlySet<LightingMoodId> = new Set([
  "morning-sun",
  "sunset-backlight",
  "night-neon",
  "indoor-fluorescent",
]);

export function resolveValidBodyPresetId(raw: string): StudioMannequinBodyPresetId {
  return Object.hasOwn(STUDIO_MANNEQUIN_BODY_PRESETS, raw)
    ? (raw as StudioMannequinBodyPresetId)
    : "neutral";
}

export function resolveValidExpressionId(raw: string): QuickExpressionPresetId {
  return VALID_EXPRESSIONS.has(raw as QuickExpressionPresetId)
    ? (raw as QuickExpressionPresetId)
    : "calm";
}

export function resolveValidLightingMoodId(raw: string): LightingMoodId {
  return VALID_LIGHTING_MOODS.has(raw as LightingMoodId)
    ? (raw as LightingMoodId)
    : "morning-sun";
}

export function resolveValidHandGripIds(raw: string): {
  readonly quickGripId: HandGripQuickPresetId;
  readonly multiGripId: MultiHandGripPresetId;
} {
  const matched = HAND_GRIP_QUICK_PRESETS.find(
    (entry) => entry.id === raw || entry.multiHandPresetId === raw,
  );
  return {
    quickGripId: matched?.id ?? "open-hand",
    multiGripId: matched?.multiHandPresetId ?? "open-hand",
  };
}

function mergeDetectedHands(existing: StudioMannequinPersistentState["hands"], grips: ExtractedPoseMetadata["handGrips"]) {
  if (!grips.left && !grips.right) return existing;
  const left = grips.left && resolveHandGripQuickPreset(grips.left, "left");
  const right = grips.right && resolveHandGripQuickPreset(grips.right, "right");
  return canonicalizeStudioMannequinHands({
    fingerPose: {
      left: left?.fingerPose.left ?? existing?.fingerPose.left,
      right: right?.fingerPose.right ?? existing?.fingerPose.right,
    },
    leftSplayDeg: left?.splayDeg ?? existing?.leftSplayDeg,
    rightSplayDeg: right?.splayDeg ?? existing?.rightSplayDeg,
  });
}

/** 읽기가 실패하면 기존 인형에 합칠 수 없다. 빈 문서로 간주해 덮어쓰지 않는다. */
export async function persistExtractedMannequinPoseState(
  extracted: ExtractedPoseMetadata,
  bodyParams?: StudioMannequinBodyParams,
  isCurrent: () => boolean = () => true,
): Promise<boolean> {
  if (!isCurrent() || extracted.status !== "extracted" || !extracted.appliedJointCount || !Object.keys(extracted.mannequinJoints).length) {
    return false;
  }
  try {
    const repo = getProductStudioMannequinStateSqliteRepository();
    const existing = await repo.load();
    if (!isCurrent()) return false;
    const params = clampStudioMannequinBodyParams(
      bodyParams ?? existing?.params ?? STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    );
    const changes = { ...extracted.mannequinJoints };
    if (!extracted.handGrips.left) delete changes.leftHand;
    if (!extracted.handGrips.right) delete changes.rightHand;
    if (!Object.keys(changes).length) return false;
    const pose = normalizeStudioMannequinPose({
      joints: { ...existing?.pose.joints, ...changes },
      pelvisOffset: existing?.pose.pelvisOffset ?? extracted.pelvisOffset,
    });
    const hands = mergeDetectedHands(existing?.hands, extracted.handGrips);
    const rig = extracted.expressionDetected
      ? canonicalizeStudioMannequinRigState({ ...existing?.rig, expression: extracted.expressionId })
      : existing?.rig;
    const nextState: StudioMannequinPersistentState = {
      params,
      pose,
      ...(hands ? { hands } : {}),
      ...(existing?.partner ? { partner: existing.partner } : {}),
      ...(existing?.imported ? { imported: existing.imported } : {}),
      ...(rig ? { rig } : {}),
    };
    const saved = await repo.save(nextState);
    return !!saved && isCurrent();
  } catch {
    return false;
  }
}

export interface UsePoserExtractedPoseHandoffOptions<
  TLensId extends string,
  TSolverId extends string,
> {
  readonly refPoseParam: string | null;
  readonly validLensIds: readonly TLensId[];
  readonly validSolverIds: readonly TSolverId[];
  readonly cameraLens: TLensId;
  readonly activeLensFovDeg: number;
  readonly selectedShotId: string;
  readonly jointSolver: TSolverId;
  readonly activePosePresetId: string | null;
  readonly activeBodyPreset: StudioMannequinBodyPresetId;
  readonly activeExpression: QuickExpressionPresetId;
  readonly lightingMoodId: LightingMoodId;
  readonly handGripId: MultiHandGripPresetId;
  readonly applyBodyRef: MutableRefObject<StudioMannequinApplyBody | null>;
  readonly quickActionRef: MutableRefObject<Studio3dQuickPoseHandle | null>;
  readonly setCameraLens: Dispatch<SetStateAction<TLensId>>;
  readonly setJointSolver: Dispatch<SetStateAction<TSolverId>>;
  readonly setSelectedShotId: Dispatch<SetStateAction<string>>;
  readonly setCameraRequest: Dispatch<SetStateAction<StudioMannequinCameraRequest>>;
  readonly setActivePosePresetId: Dispatch<SetStateAction<string | null>>;
  readonly setActiveBodyPreset: Dispatch<SetStateAction<StudioMannequinBodyPresetId>>;
  readonly setActiveExpression: Dispatch<SetStateAction<QuickExpressionPresetId>>;
  readonly setLightingMoodRequest: Dispatch<
    SetStateAction<{ readonly moodId: LightingMoodId; readonly nonce: number }>
  >;
  readonly setHandGripRequest: Dispatch<
    SetStateAction<{ readonly gripId: MultiHandGripPresetId; readonly syncAllActors: boolean; readonly nonce: number }>
  >;
  readonly onReloadPanel: () => void;
  readonly pickLang: (ko: string, en: string) => string;
}

export function usePoserExtractedPoseHandoff<
  TLensId extends string,
  TSolverId extends string,
>(options: UsePoserExtractedPoseHandoffOptions<TLensId, TSolverId>) {
  const [account] = useState(readStudioPoseAccount);
  const [refPoseOverlay, writeRefPoseOverlay] = useState<RefPoseOverlayPayload | null>(null);
  const [refPoseVisible, setRefPoseVisible] = useState(true);
  const [refPoseOpacity, setRefPoseOpacity] = useState(0.35);
  const [userPresets, setUserPresets] = useState<readonly UserPosePresetRecord[]>([]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const consumedRefPoseRef = useRef<string | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const mounted = useRef(false);
  const generation = useRef(0);
  const catalogGeneration = useRef(0);
  const requestGuard = useCallback(() => {
    const { userId, authGeneration } = useApp.getState();
    return () => mounted.current && account.isCurrent()
      && useApp.getState().userId === userId && useApp.getState().authGeneration === authGeneration;
  }, [account]);
  const setRefPoseOverlay = useCallback((value: RefPoseOverlayPayload | null) => {
    generation.current++;
    writeRefPoseOverlay(value);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const applyExtractedPose = useCallback(async function apply(
    extracted: ExtractedPoseMetadata, bodyParams?: StudioMannequinBodyParams, restoreSettings?: () => void,
    retryPreset?: () => Promise<void>,
  ): Promise<void> {
    const opts = optionsRef.current;
    const token = ++generation.current;
    const live = requestGuard();
    const current = () => live() && generation.current === token && optionsRef.current.refPoseParam === opts.refPoseParam;
    if (!current()) return;
    if (extracted.status !== "extracted") {
      toast(
        opts.pickLang(
          "배경 참고 오버레이를 열었어요. 컷에서 인물을 찾지 못해 포저에서 직접 자세를 맞춰 주세요.",
          "Opened the background reference overlay. No figure was detected, so adjust the pose manually.",
        ),
        { tone: "info", durationMs: 4_000 },
      );
      return;
    }

    const persisted = await persistExtractedMannequinPoseState(extracted, bodyParams, current);
    if (!current()) return;
    if (!persisted) {
      toast(opts.pickLang(
        "추출한 자세를 저장하지 못해 현재 인형을 그대로 뒀어요. 저장 상태를 확인한 뒤 다시 시도해 주세요.",
        "The extracted pose could not be saved. The current figure was kept. Check storage and try again.",
      ), {
        tone: "error",
        action: { label: opts.pickLang("다시 시도", "Retry"), onAction: () => {
          if (current()) void (retryPreset ? retryPreset() : apply(extracted, bodyParams, restoreSettings));
        } },
      });
      return;
    }
    restoreSettings?.();
    if (extracted.expressionDetected) {
      opts.setActiveExpression(extracted.expressionId);
      opts.quickActionRef.current?.applyExpression(extracted.expressionId);
    }
    // 빠른 파지는 양손을 동시에 바꾼다. 한쪽만 감지됐거나 모양이 다르면 저장한 손별 상태만 읽는다.
    const { left, right } = extracted.handGrips;
    if (left && left === right) {
      const grip = resolveValidHandGripIds(left);
      opts.setHandGripRequest(prev => ({ gripId: grip.multiGripId, syncAllActors: false, nonce: prev.nonce + 1 }));
      opts.quickActionRef.current?.applyHandGrip(grip.quickGripId, false);
    }
    opts.onReloadPanel();

    const percent = Math.round(extracted.overallConfidence * 100);
    const kept = [
      !extracted.expressionDetected && opts.pickLang("표정", "expression"),
      !left && opts.pickLang("왼손", "left hand"),
      !right && opts.pickLang("오른손", "right hand"),
    ].filter(Boolean).join(opts.pickLang("·", ", "));
    const labels = {
      torso: opts.pickLang("몸통", "torso"), leftArm: opts.pickLang("왼팔", "left arm"),
      rightArm: opts.pickLang("오른팔", "right arm"), leftLeg: opts.pickLang("왼다리", "left leg"),
      rightLeg: opts.pickLang("오른다리", "right leg"),
    };
    const review = extracted.lowConfidenceGroups.map(id => labels[id]).join(", ");
    toast(
      opts.pickLang(
        `추출한 자세를 적용했어요 · 신뢰도 ${percent}%${kept ? ` · ${kept} 유지` : ""}${review ? ` · ${review} 확인 권장` : ""}`,
        `Applied the pose · ${percent}% confidence${kept ? ` · Kept ${kept}` : ""}${review ? ` · Check ${review}` : ""}`,
      ),
      { tone: "success", durationMs: 4_000 },
    );
  }, [requestGuard]);

  useEffect(() => {
    if (!account.isCurrent()) return;
    const refPoseParam = options.refPoseParam;
    if (!refPoseParam || consumedRefPoseRef.current === refPoseParam || typeof window === "undefined") {
      return;
    }
    consumedRefPoseRef.current = refPoseParam;
    const payload = consumeRefPoseOverlay(refPoseParam);
    if (!payload) return;
    setRefPoseOverlay(payload);
    setRefPoseVisible(true);
    if (payload.extractedPose) {
      void applyExtractedPose(payload.extractedPose);
    }
  }, [account, applyExtractedPose, options.refPoseParam, setRefPoseOverlay]);

  const loadUserPresets = useCallback(async () => {
    const live = requestGuard();
    if (!live()) return;
    const request = ++catalogGeneration.current;
    try {
      const presets = await listUserPosePresets();
      if (live() && catalogGeneration.current === request) setUserPresets(presets);
    } catch {
      if (!live() || catalogGeneration.current !== request) return;
      toast(optionsRef.current.pickLang("내 포즈를 읽지 못했어요. 목록을 다시 열어 주세요.", "Could not read your poses. Reopen the list."), { tone: "error" });
    }
  }, [requestGuard]);

  const reportPresetChange = useCallback(async () => {
    toast(optionsRef.current.pickLang(
      "다른 창에서 이 포즈를 변경하거나 삭제했어요. 최신 목록에서 다시 선택해 주세요.",
      "This pose changed or was deleted in another window. Choose it again from the latest list.",
    ), { tone: "error" });
    await loadUserPresets();
  }, [loadUserPresets]);

  const handleSaveUserPreset = useCallback(async () => {
    const live = requestGuard();
    if (!live()) return;
    const opts = optionsRef.current;
    try {
      const snapshot = opts.quickActionRef.current?.readUserPosePreset?.();
      if (!snapshot) throw new Error(opts.pickLang("준비된 단일 기본 인형에서만 현재 포즈를 저장할 수 있어요.", "Current pose can only be saved from a ready single native mannequin."));
      const saved = await saveUserPosePreset({
        name: presetNameInput.trim() || opts.pickLang(`내 포즈 ${userPresets.length + 1}`, `My pose ${userPresets.length + 1}`),
        cameraLensId: opts.cameraLens,
        cameraFovDeg: opts.activeLensFovDeg,
        shotId: opts.selectedShotId,
        jointSolverId: opts.jointSolver,
        posePresetId: opts.activePosePresetId,
        bodyPresetId: opts.activeBodyPreset,
        expressionId: snapshot.expressionId ?? opts.activeExpression,
        lightingMoodId: opts.lightingMoodId,
        handGripId: opts.handGripId,
        bodyParams: { ...snapshot.params },
        pose: snapshot.pose,
        hands: snapshot.hands,
        refOverlayHash: refPoseOverlay?.contentHash,
        extractedPose: refPoseOverlay?.extractedPose,
      });
      if (!live()) return;
      setPresetNameInput(prev => prev === presetNameInput ? "" : prev);
      toast(
        opts.pickLang(`내 포즈 프리셋 "${saved.name}"을 저장했어요.`, `Saved pose preset "${saved.name}".`),
        { tone: "success", durationMs: 3_000 },
      );
      await loadUserPresets();
    } catch (cause) {
      if (!live()) return;
      if (cause instanceof StudioPoseRowConflict) return reportPresetChange();
      toast(
        cause instanceof Error ? cause.message : opts.pickLang("포즈 프리셋 저장 실패", "Failed to save pose preset"),
        { tone: "error" },
      );
    }
  }, [presetNameInput, refPoseOverlay, userPresets.length, loadUserPresets, requestGuard, reportPresetChange]);

  const handleDeleteUserPreset = useCallback(async (presetId: string) => {
    const live = requestGuard();
    const selected = userPresets.find(preset => preset.id === presetId);
    if (!live() || !selected) return;
    generation.current++;
    try {
      await deleteUserPosePreset(presetId, undefined, selected);
      if (live()) await loadUserPresets();
    } catch (error) {
      if (!live()) return;
      if (error instanceof StudioPoseRowConflict) return reportPresetChange();
      toast(optionsRef.current.pickLang("포즈를 삭제하지 못했어요. 다시 시도해 주세요.", "Could not delete this pose. Try again."), { tone: "error" });
    }
  }, [loadUserPresets, reportPresetChange, requestGuard, userPresets]);

  const handleApplyUserPreset = useCallback(async function restore(preset: UserPosePresetRecord): Promise<void> {
    const opts = optionsRef.current;
    const live = requestGuard();
    if (!live()) return;
    const token = ++generation.current;
    const current = () => live() && generation.current === token && optionsRef.current.refPoseParam === opts.refPoseParam;
    try {
      const matches = await isStoredUserPosePresetCurrent(preset);
      if (!current()) return;
      if (!matches) return reportPresetChange();
    } catch {
      if (current()) toast(opts.pickLang("저장된 포즈를 확인하지 못해 현재 자세를 유지했어요.", "Could not verify the saved pose. Your current pose was kept."), { tone: "error" });
      return;
    }
    const extracted = !preset.pose && preset.extractedPose?.status === "extracted" ? preset.extractedPose : null;
    const bodyId = resolveValidBodyPresetId(preset.bodyPresetId);
    const bodyParams = clampStudioMannequinBodyParams({
      ...STUDIO_MANNEQUIN_BODY_PRESETS[bodyId].params,
      ...(preset.bodyParams ?? {}),
    });
    const applyAppearance = () => {
      if (!live() || (!extracted && !current())) return;
      if (opts.validLensIds.includes(preset.cameraLensId as TLensId)) {
        opts.setCameraLens(preset.cameraLensId as TLensId);
      }
      if (opts.validSolverIds.includes(preset.jointSolverId as TSolverId)) {
        opts.setJointSolver(preset.jointSolverId as TSolverId);
      }
      opts.setSelectedShotId(preset.shotId);
      opts.setCameraRequest((prev) => ({ fovDeg: preset.cameraFovDeg, nonce: prev.nonce + 1 }));

      opts.setActiveBodyPreset(bodyId);
      opts.setActivePosePresetId(preset.posePresetId);
      if (!preset.pose && !extracted) void opts.applyBodyRef.current?.(bodyParams, preset.posePresetId ?? undefined);

      if (!extracted) {
        const expressionId = resolveValidExpressionId(preset.expressionId);
        opts.setActiveExpression(expressionId);
        opts.quickActionRef.current?.applyExpression(expressionId);
      }

      const lightingMoodId = resolveValidLightingMoodId(preset.lightingMoodId);
      opts.setLightingMoodRequest((prev) => ({ moodId: lightingMoodId, nonce: prev.nonce + 1 }));
      opts.quickActionRef.current?.applyLightingTimeOfDay(
        resolveTimeOfDayFromLightingMood(lightingMoodId),
      );

      if (!extracted && !preset.hands) {
        const grip = resolveValidHandGripIds(preset.handGripId);
        opts.setHandGripRequest((prev) => ({
          gripId: grip.multiGripId,
          syncAllActors: false,
          nonce: prev.nonce + 1,
        }));
        opts.quickActionRef.current?.applyHandGrip(grip.quickGripId, false);
      }
    };
    if (preset.pose) {
      const apply = opts.quickActionRef.current?.applyUserPosePreset;
      const outcome = await (preset.hands ? apply?.(bodyParams, preset.pose, applyAppearance, preset.hands)
        : apply?.(bodyParams, preset.pose, applyAppearance)) ?? "blocked";
      if (!current()) return;
      if (outcome === "blocked") {
        toast(opts.pickLang("현재 인형에 저장 포즈를 적용할 수 없어요. 준비 상태와 관절 잠금을 확인해 주세요.", "Could not restore the saved pose. Check mannequin readiness and joint locks."), { tone: "error" });
      } else if (outcome === "applied-persistence-unconfirmed") {
        toast(opts.pickLang("포즈를 현재 화면에 적용했지만 저장을 확인하지 못했어요. 저장 상태를 확인하고 다시 저장해 주세요.", "Pose applied locally, but saving could not be confirmed. Check the save status and try saving again."), { tone: "error" });
      }
      return;
    }
    if (extracted) await applyExtractedPose(extracted, bodyParams, applyAppearance, () => restore(preset));
    else applyAppearance();
  }, [applyExtractedPose, reportPresetChange, requestGuard]);

  const visible = account.isCurrent();
  return {
    refPoseOverlay: visible ? refPoseOverlay : null,
    setRefPoseOverlay,
    refPoseVisible,
    setRefPoseVisible,
    refPoseOpacity,
    setRefPoseOpacity,
    userPresets: visible ? userPresets : [],
    presetNameInput: visible ? presetNameInput : "",
    setPresetNameInput,
    loadUserPresets,
    handleSaveUserPreset,
    handleDeleteUserPreset,
    handleApplyUserPreset,
  };
}
