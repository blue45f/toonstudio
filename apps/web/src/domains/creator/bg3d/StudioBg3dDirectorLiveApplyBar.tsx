/**
 * StudioBg3dDirectorLiveApplyBar.tsx
 *
 * 5-Lens Web3D 연출 브리지 실행 바:
 * 현재 선택된 렌즈·아키타입·콘티 샷에 대응하는 실제 카메라(초점거리·더치 롤·렌즈 시프트),
 * 6-Pass LT, 선화 프리뷰를 라이브 3D 뷰포트(`proSuiteRuntime`)에 원클릭 적용하고
 * 직전 구도·선화·6-Pass 상태로 즉시 되돌리기(Undo)를 지원한다.
 */
import { Camera, Clapperboard, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";

import type { StoryboardCameraShotCode } from "../fresh-ideas/fresh-ideas-storyboard-blueprints";
import {
  buildBg3dFiveLensChoreography,
  resolveFullSixPassLtSettings,
} from "./studio-bg3d-5lens-choreography-bridge";
import type { FreshIdeaLensId } from "./studio-bg3d-fresh-ideas-verify-ai";
import {
  useStudioBg3dProSuiteRuntime,
  type StudioBg3dProSuiteRuntimeValue,
} from "./studio-bg3d-pro-suite-runtime-context";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dSixPassLtSettings,
} from "./studio-bg3d-scene-document-types";
import type { WebtoonCutArchetypeId } from "./studio-bg3d-shot-continuity-linked-ink";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

interface DirectorUndoSnapshot {
  readonly camera: StudioBg3dCameraSettings;
  readonly lineArtPreview: boolean;
  readonly sixPassLt: StudioBg3dSixPassLtSettings | null;
}

export interface StudioBg3dDirectorLiveApplyBarProps {
  readonly disabled?: boolean;
  readonly lensId: FreshIdeaLensId;
  readonly archetypeId: WebtoonCutArchetypeId;
  readonly cameraShotCode?: StoryboardCameraShotCode | null;
  readonly proSuiteRuntime?: StudioBg3dProSuiteRuntimeValue | null;
  readonly onApplySceneCamera?: (
    camera: StudioBg3dCameraSettings,
    labelKo: string,
  ) => void;
  readonly onSyncSceneLineArt?: (enabled: boolean, summaryKo: string) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function StudioBg3dDirectorLiveApplyBar({
  disabled = false,
  lensId,
  archetypeId,
  cameraShotCode = null,
  proSuiteRuntime: explicitRuntime,
  onApplySceneCamera,
  onSyncSceneLineArt,
  onStatusChange,
}: StudioBg3dDirectorLiveApplyBarProps) {
  const contextRuntime = useStudioBg3dProSuiteRuntime();
  const runtime = explicitRuntime ?? contextRuntime;
  const [undoSnapshot, setUndoSnapshot] = useState<DirectorUndoSnapshot | null>(null);
  const [lastAppliedLabelKo, setLastAppliedLabelKo] = useState<string | null>(null);

  const plan = useMemo(
    () =>
      buildBg3dFiveLensChoreography({
        lensId,
        archetypeId,
        cameraShotCode,
        sceneSummary: runtime?.sceneSummary ?? null,
        baseCamera: runtime?.baseCamera ?? null,
      }),
    [lensId, archetypeId, cameraShotCode, runtime?.sceneSummary, runtime?.baseCamera],
  );

  const hostConnected = Boolean(runtime || onApplySceneCamera);
  const applyDisabled = disabled || Boolean(runtime?.disabled) || !hostConnected;

  const budgetToneClass =
    plan.glbBudgetAudit.status === "pass"
      ? "bg-good"
      : plan.glbBudgetAudit.status === "over-budget"
        ? "bg-bad"
        : "bg-warn";

  const handleApplyLive = () => {
    if (applyDisabled) return;

    if (runtime) {
      setUndoSnapshot((prev) =>
        prev ?? {
          camera: runtime.baseCamera,
          lineArtPreview: runtime.sceneSummary?.lineArtPreview ?? false,
          sixPassLt: runtime.sixPassLt ?? null,
        },
      );
      runtime.onApplyCameraView(plan.camera);
      runtime.onComposeLens?.(plan.camera.fovDegrees, true);
      runtime.onSetLineArtPreview?.(plan.celShadeProfile.lineArtPreviewEnabled);
      runtime.onSetSixPassLt?.(
        resolveFullSixPassLtSettings(plan.sixPassLt, runtime.sixPassLt),
      );
    } else {
      setUndoSnapshot((prev) =>
        prev ?? {
          camera: {
            position: [0, 1.5, 5],
            target: [0, 1.35, 0],
            fovDegrees: 42,
            up: [0, 1, 0],
          },
          lineArtPreview: false,
          sixPassLt: null,
        },
      );
      onApplySceneCamera?.(plan.camera, plan.choreographySummaryKo);
      onSyncSceneLineArt?.(
        plan.celShadeProfile.lineArtPreviewEnabled,
        plan.choreographySummaryKo,
      );
    }

    setLastAppliedLabelKo(plan.choreographySummaryKo);
    onStatusChange?.(`5-Lens 라이브 3D 뷰포트 적용 완료 · ${plan.choreographySummaryKo}`);
  };

  const handleUndo = () => {
    if (!undoSnapshot || disabled || Boolean(runtime?.disabled)) return;
    if (runtime) {
      runtime.onApplyCameraView(undoSnapshot.camera);
      runtime.onComposeLens?.(undoSnapshot.camera.fovDegrees, false);
      runtime.onSetLineArtPreview?.(undoSnapshot.lineArtPreview);
      runtime.onSetSixPassLt?.(undoSnapshot.sixPassLt);
    } else {
      onApplySceneCamera?.(undoSnapshot.camera, "이전 구도 복원");
      onSyncSceneLineArt?.(undoSnapshot.lineArtPreview, "이전 선화 상태 복원");
    }
    setUndoSnapshot(null);
    setLastAppliedLabelKo(null);
    onStatusChange?.("직전 3D 구도·선화·6-Pass 상태로 되돌렸어요.");
  };

  const handleCaptureShot = () => {
    if (!runtime || applyDisabled) return;
    runtime.onCaptureCurrentShot();
    onStatusChange?.(`현재 5-Lens 구도 컷 스냅샷 저장 (${plan.resolvedShotCode} · ${plan.focalLengthMm}mm)`);
  };

  return (
    <div
      data-testid="bg3d-5lens-director-live-apply-bar"
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-semibold text-fg">
          <Clapperboard
            size={16}
            strokeWidth={1.5}
            className="shrink-0 text-fg-2"
            aria-hidden
          />
          <span>5-Lens 라이브 Web3D 연출 브리지</span>
        </span>
        <span
          data-testid="bg3d-5lens-glb-budget-audit"
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1 font-mono text-xs tabular-nums text-fg-2"
        >
          <span className={`size-2 shrink-0 rounded-full ${budgetToneClass}`} aria-hidden />
          <span>{plan.glbBudgetAudit.summaryKo}</span>
        </span>
      </div>

      <p
        data-testid="bg3d-5lens-choreography-summary"
        className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs leading-5 tabular-nums text-fg-2"
      >
        {plan.choreographySummaryKo}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={applyDisabled}
            data-testid="bg3d-5lens-live-apply-btn"
            onClick={handleApplyLive}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
          >
            <Clapperboard size={15} strokeWidth={1.75} aria-hidden />
            <span>5-Lens 라이브 3D 뷰포트 적용</span>
          </button>

          <button
            type="button"
            disabled={!undoSnapshot || disabled || Boolean(runtime?.disabled)}
            data-testid="bg3d-5lens-live-undo-btn"
            onClick={handleUndo}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
          >
            <RotateCcw size={14} strokeWidth={1.75} aria-hidden />
            <span>이전 구도·선화 되돌리기 (Undo)</span>
          </button>

          {runtime ? (
            <button
              type="button"
              disabled={applyDisabled}
              data-testid="bg3d-5lens-capture-shot-btn"
              onClick={handleCaptureShot}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
            >
              <Camera size={14} strokeWidth={1.75} aria-hidden />
              <span>현재 컷 스냅샷 저장</span>
            </button>
          ) : null}
        </div>

        <span
          role="status"
          data-testid="bg3d-5lens-live-apply-status"
          className="text-xs text-fg-3"
        >
          {!hostConnected
            ? "편집 가능한 3D 뷰포트를 열면 라이브 적용이 활성화돼요."
            : lastAppliedLabelKo
              ? "라이브 3D 뷰포트에 연출이 적용되었어요."
              : "카메라·6-Pass LT·선화 프리뷰를 한 번에 동기화해요."}
        </span>
      </div>
    </div>
  );
}
