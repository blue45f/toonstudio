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
import type { ExtractedPoseMetadata } from "./reverse-cut-pose-extractor";
import {
  consumeRefPoseOverlay,
  deleteUserPosePreset,
  listUserPosePresets,
  saveUserPosePreset,
  type RefPoseOverlayPayload,
  type UserPosePresetRecord,
} from "./user-pose-preset-store";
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

/**
 * 추출된 3D 마네킹 관절을 로컬 SQLite 상태 저장소에 정본 형태로 기록해
 * `StudioMannequinPoserPanel` 이 마운트/재하이드레이션 시 즉시 반영하도록 돕는다.
 */
export async function persistExtractedMannequinPoseState(
  extracted: ExtractedPoseMetadata,
  bodyParams?: StudioMannequinBodyParams,
): Promise<boolean> {
  if (extracted.status !== "extracted" || Object.keys(extracted.mannequinJoints).length === 0) {
    return false;
  }
  try {
    const repo = getProductStudioMannequinStateSqliteRepository();
    const existing = await repo.load().catch(() => null);
    const params = clampStudioMannequinBodyParams(
      bodyParams ?? existing?.params ?? STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    );
    const pose = normalizeStudioMannequinPose({
      joints: extracted.mannequinJoints,
      pelvisOffset: extracted.pelvisOffset ?? [0, 0, 0],
    });
    const handSpec = resolveHandGripQuickPreset(extracted.handGripId, "both");
    const hands = canonicalizeStudioMannequinHands({
      fingerPose: handSpec.fingerPose,
      leftSplayDeg: handSpec.splayDeg,
      rightSplayDeg: handSpec.splayDeg,
    });
    const rig = canonicalizeStudioMannequinRigState({
      ...existing?.rig,
      expression: extracted.expressionId,
    });
    const nextState: StudioMannequinPersistentState = {
      params,
      pose,
      ...(hands ? { hands } : {}),
      ...(existing?.partner ? { partner: existing.partner } : {}),
      ...(rig ? { rig } : {}),
    };
    await repo.save(nextState);
    return true;
  } catch (error) {
    void error;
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
  const [refPoseOverlay, setRefPoseOverlay] = useState<RefPoseOverlayPayload | null>(null);
  const [refPoseVisible, setRefPoseVisible] = useState(true);
  const [refPoseOpacity, setRefPoseOpacity] = useState(0.35);
  const [userPresets, setUserPresets] = useState<readonly UserPosePresetRecord[]>([]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const consumedRefPoseRef = useRef<string | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const applyExtractedPose = useCallback(async (extracted: ExtractedPoseMetadata) => {
    const opts = optionsRef.current;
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

    const expressionId = resolveValidExpressionId(extracted.expressionId);
    const grip = resolveValidHandGripIds(extracted.handGripId);
    opts.setActiveExpression(expressionId);
    opts.quickActionRef.current?.applyExpression(expressionId);
    opts.setHandGripRequest((prev) => ({
      gripId: grip.multiGripId,
      syncAllActors: false,
      nonce: prev.nonce + 1,
    }));
    opts.quickActionRef.current?.applyHandGrip(grip.quickGripId, false);

    const persisted = await persistExtractedMannequinPoseState(extracted);
    if (persisted) {
      opts.onReloadPanel();
    }

    const percent = Math.round(extracted.overallConfidence * 100);
    const lowNoticeKo = extracted.lowConfidenceGroups.length > 0
      ? ` · 보정 권장: ${extracted.lowConfidenceGroups.join(", ")}`
      : "";
    toast(
      opts.pickLang(
        `3D 포즈 자동 추출 적용됨 · 관절 ${extracted.appliedJointCount}개 · 신뢰도 ${percent}%${lowNoticeKo}`,
        `Applied extracted 3D pose · ${extracted.appliedJointCount} joints · ${percent}% confidence`,
      ),
      { tone: "success", durationMs: 4_000 },
    );
  }, []);

  useEffect(() => {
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
  }, [applyExtractedPose, options.refPoseParam]);

  const loadUserPresets = useCallback(async () => {
    try {
      setUserPresets(await listUserPosePresets());
    } catch (error) {
      void error;
      setUserPresets([]);
    }
  }, []);

  const handleSaveUserPreset = useCallback(async () => {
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
        expressionId: opts.activeExpression,
        lightingMoodId: opts.lightingMoodId,
        handGripId: opts.handGripId,
        bodyParams: { ...snapshot.params },
        pose: snapshot.pose,
        refOverlayHash: refPoseOverlay?.contentHash,
        extractedPose: refPoseOverlay?.extractedPose,
      });
      setUserPresets((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      setPresetNameInput("");
      toast(
        opts.pickLang(`내 포즈 프리셋 "${saved.name}"을 저장했어요.`, `Saved pose preset "${saved.name}".`),
        { tone: "success", durationMs: 3_000 },
      );
    } catch (cause) {
      toast(
        cause instanceof Error ? cause.message : opts.pickLang("포즈 프리셋 저장 실패", "Failed to save pose preset"),
        { tone: "error" },
      );
    }
  }, [presetNameInput, refPoseOverlay, userPresets.length]);

  const handleDeleteUserPreset = useCallback(async (presetId: string) => {
    await deleteUserPosePreset(presetId);
    setUserPresets((prev) => prev.filter((item) => item.id !== presetId));
  }, []);

  const handleApplyUserPreset = useCallback(async (preset: UserPosePresetRecord) => {
    const opts = optionsRef.current;
    const bodyId = resolveValidBodyPresetId(preset.bodyPresetId);
    const bodyParams = clampStudioMannequinBodyParams({
      ...STUDIO_MANNEQUIN_BODY_PRESETS[bodyId].params,
      ...(preset.bodyParams ?? {}),
    });
    const applyAppearance = () => {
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
      if (!preset.pose) void opts.applyBodyRef.current?.(bodyParams, preset.posePresetId ?? undefined);

      const expressionId = resolveValidExpressionId(preset.expressionId);
      opts.setActiveExpression(expressionId);
      opts.quickActionRef.current?.applyExpression(expressionId);

      const lightingMoodId = resolveValidLightingMoodId(preset.lightingMoodId);
      opts.setLightingMoodRequest((prev) => ({ moodId: lightingMoodId, nonce: prev.nonce + 1 }));
      opts.quickActionRef.current?.applyLightingTimeOfDay(
        resolveTimeOfDayFromLightingMood(lightingMoodId),
      );

      const grip = resolveValidHandGripIds(preset.handGripId);
      opts.setHandGripRequest((prev) => ({
        gripId: grip.multiGripId,
        syncAllActors: false,
        nonce: prev.nonce + 1,
      }));
      opts.quickActionRef.current?.applyHandGrip(grip.quickGripId, false);
    };
    if (preset.pose) {
      const outcome = await opts.quickActionRef.current?.applyUserPosePreset?.(bodyParams, preset.pose, applyAppearance) ?? "blocked";
      if (outcome === "blocked") {
        toast(opts.pickLang("현재 인형에 저장 포즈를 적용할 수 없어요. 준비 상태와 관절 잠금을 확인해 주세요.", "Could not restore the saved pose. Check mannequin readiness and joint locks."), { tone: "error" });
      } else if (outcome === "applied-persistence-unconfirmed") {
        toast(opts.pickLang("포즈를 현재 화면에 적용했지만 저장을 확인하지 못했어요. 저장 상태를 확인하고 다시 저장해 주세요.", "Pose applied locally, but saving could not be confirmed. Check the save status and try saving again."), { tone: "error" });
      }
      return;
    }
    // Existing base-preset/reference-only path.
    applyAppearance();

    if (preset.extractedPose?.status === "extracted") {
      void persistExtractedMannequinPoseState(
        preset.extractedPose,
        bodyParams,
      ).then((persisted) => {
        if (persisted) opts.onReloadPanel();
      });
    }
  }, []);

  return {
    refPoseOverlay,
    setRefPoseOverlay,
    refPoseVisible,
    setRefPoseVisible,
    refPoseOpacity,
    setRefPoseOpacity,
    userPresets,
    presetNameInput,
    setPresetNameInput,
    loadUserPresets,
    handleSaveUserPreset,
    handleDeleteUserPreset,
    handleApplyUserPreset,
  };
}
