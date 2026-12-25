import { AlertTriangle, Check, ChevronDown, Crosshair, Magnet, Minus, MoveDown, MoveUp, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { useEffect, useId, useRef, type Dispatch, type SetStateAction } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import { studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import type { StudioBg3dGlbUnitAxisReport } from "./studio-bg3d-glb-unit-axis-diagnostics";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import {
  normalizeStudioBg3dSnapSettings,
  STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG,
  STUDIO_BG3D_TRANSLATE_STEP_OPTIONS,
  studioBg3dSnapSettingsSummary,
  type StudioBg3dAxisLock,
  type StudioBg3dSnapAxis,
  type StudioBg3dSnapSettings,
} from "./studio-bg3d-object-ops";

import type { StudioBg3dPlacementTargetKind } from "./studio-bg3d-placement-session";

export interface StudioBg3dPlacementPreviewBarProps {
  readonly asset: Pick<StudioBg3dPlacementPreviewAsset, "modelId" | "name">;
  readonly modelLibrary?: readonly Pick<Bg3dModelLibraryEntry, "id" | "name" | "source">[];
  readonly targetKind: StudioBg3dPlacementTargetKind;
  readonly glbDiagnostics?: StudioBg3dGlbUnitAxisReport;
  readonly viewportButtonClassName: string;
  readonly onConfirm: () => void;
  readonly onRotateCounterClockwise: () => void;
  readonly onRotateClockwise: () => void;
  readonly onCancel: () => void;
  readonly onScale?: (factor: number) => void;
  readonly onOffset?: (distance: number) => void;
  readonly onRepeat?: () => void;
  readonly scaleFactor?: number;
  readonly busy?: boolean;
}

const AXIS_LOCK_OPTIONS: readonly { readonly id: StudioBg3dAxisLock; readonly label: string }[] = [
  { id: "xyz", label: "XYZ 자유" },
  { id: "xz", label: "XZ(바닥)" },
  { id: "x", label: "X축" },
  { id: "y", label: "Y축" },
  { id: "z", label: "Z축" },
];

const SNAP_AXIS_OPTIONS: readonly { readonly id: StudioBg3dSnapAxis; readonly label: string }[] = [
  { id: "xyz", label: "XYZ" },
  { id: "xz", label: "XZ(바닥)" },
  { id: "x", label: "X" },
  { id: "y", label: "Y" },
  { id: "z", label: "Z" },
  { id: "none", label: "회전만" },
];

export function StudioBg3dPlacementPreviewBar({
  asset,
  modelLibrary,
  targetKind,
  glbDiagnostics,
  viewportButtonClassName,
  onConfirm,
  onRotateCounterClockwise,
  onRotateClockwise,
  onCancel,
  onScale, onOffset, onRepeat, scaleFactor = 1, busy = false,
}: StudioBg3dPlacementPreviewBarProps) {
  const id = useId();
  const bt = useBilingual("StudioBg3dPlacementPreviewBar");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const controlClassName = cx(viewportButtonClassName, "min-h-11 min-w-11 shrink-0");
  useEffect(() => {
    const button = confirmRef.current;
    const ownerWindow = button?.ownerDocument.defaultView;
    if (!button || !ownerWindow) return;
    const compact = ownerWindow.matchMedia?.("(max-width: 599px), (max-width: 1023px) and (orientation: portrait)").matches;
    if (compact || button.ownerDocument.activeElement?.matches(":focus-visible")) button.focus();
  }, []);
  const assetName = modelLibrary?.find((entry) => entry.source === "sample" && entry.id === asset.modelId)?.name ?? asset.name;
  const placementTitle = formatI18nTemplate(bt("{assetName} 배치", "Place {assetName}"), { assetName });
  return (
    <div
      data-bg3d-viewport-control="true"
      data-testid="bg3d-placement-preview-bar"
      role="group"
      aria-busy={busy}
      aria-labelledby={`${id}-asset`}
      aria-describedby={`${id}-instructions`}
      className="absolute inset-x-2 bottom-2 z-20 mx-auto flex max-w-xl flex-col gap-1.5 rounded-xl border border-accent/45 bg-panel p-2 shadow-lg sm:bottom-2.5 sm:px-3"
    >
      <div className="flex items-center gap-2">
        <Crosshair className="hidden shrink-0 text-accent sm:block" size={17} aria-hidden />
        <div role="status" className="min-w-0 flex-1">
          <p id={`${id}-asset`} className="truncate text-xs font-bold text-fg">{placementTitle}</p>
          <p id={`${id}-instructions`} className="text-xs font-medium text-fg-3 [word-break:keep-all]">
            {targetKind === "surface" ? bt("표면", "Surface") : bt("바닥", "Floor")}{" · "}
            <span className="pointer-coarse:hidden">
              {bt("클릭 확정 · Alt+휠 회전 · Ctrl+휠 크기 · Shift 표면 수직 이동 · [ ] 회전", "Click to confirm · Alt+wheel rotates · Ctrl+wheel scales · Shift moves along the surface normal · [ ] rotates")}
            </span>
            <span className="hidden pointer-coarse:inline">
              {bt("장면을 탭해 위치를 고른 뒤 ‘이 위치에 배치’를 누르세요.", "Tap the scene to aim, then select Place here.")}
            </span>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          ref={confirmRef}
          type="button"
          data-testid="bg3d-confirm-placement"
          className="mr-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={onConfirm}
          disabled={busy}
        >
          <Check size={16} aria-hidden />
          {busy ? bt("확정 확인 중", "Confirming") : bt("이 위치에 배치", "Place here")}
        </button>
        {onRepeat ? <button type="button" className={cx(controlClassName, "text-xs font-semibold leading-4 [word-break:keep-all]")} disabled={busy} onClick={onRepeat} title={bt("배치 후 같은 객체 계속 배치 · Ctrl+클릭", "Place and continue · Ctrl+click")}>{bt("계속 배치", "Place another")}</button> : null}
        <button
          type="button"
          aria-label={bt("3D 배치 왼쪽으로 15도 회전", "Rotate 3D placement left by 15 degrees")}
          title={bt("왼쪽 15° ([)", "Rotate left 15° ([)")}
          className={controlClassName}
          onClick={onRotateCounterClockwise}
          disabled={busy}
        >
          <RotateCcw size={16} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={bt("3D 배치 오른쪽으로 15도 회전", "Rotate 3D placement right by 15 degrees")}
          title={bt("오른쪽 15° (])", "Rotate right 15° (])")}
          className={controlClassName}
          onClick={onRotateClockwise}
          disabled={busy}
        >
          <RotateCw size={16} aria-hidden />
        </button>
        {onScale ? <>
          <button type="button" className={controlClassName} disabled={busy} aria-label={bt("배치 크기 줄이기", "Decrease placement size")} onClick={() => onScale(1 / 1.1)}><Minus size={16} aria-hidden /></button>
          <span className="text-xs tabular-nums text-fg">{Math.round(scaleFactor * 100)}%</span>
          <button type="button" className={controlClassName} disabled={busy} aria-label={bt("배치 크기 늘리기", "Increase placement size")} onClick={() => onScale(1.1)}><Plus size={16} aria-hidden /></button>
        </> : null}
        {onOffset ? <>
          <button type="button" className={controlClassName} disabled={busy} aria-label={bt("표면 수직 방향으로 0.1m 가까이", "Move 0.1m toward the surface")} onClick={() => onOffset(-0.1)}><MoveDown size={16} aria-hidden /></button>
          <button type="button" className={controlClassName} disabled={busy} aria-label={bt("표면 수직 방향으로 0.1m 멀리", "Move 0.1m away from the surface")} onClick={() => onOffset(0.1)}><MoveUp size={16} aria-hidden /></button>
        </> : null}
        <button
          type="button"
          aria-label={bt("3D 모델 배치 취소", "Cancel 3D model placement")}
          title={bt("배치 취소 (Esc)", "Cancel placement (Esc)")}
          className={cx(controlClassName, "text-bad hover:text-bad")}
          onClick={onCancel}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      {glbDiagnostics?.hasWarning ? (
        <div
          data-testid="bg3d-glb-unit-axis-preview-alert"
          className="flex items-start gap-2 rounded-lg border border-warn/45 bg-warn/10 px-2.5 py-1.5 text-xs leading-snug text-fg"
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-fg">{glbDiagnostics.headlineKo}</p>
            <p className="mt-0.5 text-fg-2">{glbDiagnostics.guidanceKo}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface StudioBg3dSnapAndAxisQuickCardProps {
  readonly snapSettings: StudioBg3dSnapSettings;
  readonly setSnapSettings: Dispatch<SetStateAction<StudioBg3dSnapSettings>>;
  readonly hasSelection: boolean;
  readonly selectedIsLocked: boolean;
  readonly onGroundSelected: () => void;
  readonly selectedGlbDiagnostics?: StudioBg3dGlbUnitAxisReport | null;
  readonly onStandUpAndGroundSelectedModel?: (() => void) | null;
}

export function StudioBg3dSnapAndAxisQuickCard({
  snapSettings,
  setSnapSettings,
  hasSelection,
  selectedIsLocked,
  onGroundSelected,
  selectedGlbDiagnostics,
  onStandUpAndGroundSelectedModel,
}: StudioBg3dSnapAndAxisQuickCardProps) {
  const activeAxisLock: StudioBg3dAxisLock = snapSettings.axisLock ?? "xyz";
  const focusOutline =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <div className="mb-4 space-y-2.5 rounded-xl border border-line/80 bg-card/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-fg [word-break:keep-all]">3D 배치 · 축 고정 · 스냅</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="bg3d-quick-ground-btn"
            disabled={!hasSelection || selectedIsLocked}
            title="선택한 모델의 바닥을 기준면에 바로 맞춰요"
            className={cx(
              "inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-45 [word-break:keep-all] pointer-coarse:min-h-11",
              focusOutline,
            )}
            onClick={onGroundSelected}
          >
            <MoveDown size={13} aria-hidden />
            바닥 맞춤
          </button>
          <button
            type="button"
            aria-pressed={snapSettings.enabled}
            className={cx(
              "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all] pointer-coarse:min-h-11",
              focusOutline,
              snapSettings.enabled
                ? "border-accent/55 bg-accent text-on-accent"
                : "border-line bg-panel text-fg-2 hover:bg-accent-soft hover:text-accent",
            )}
            onClick={() =>
              setSnapSettings((prev) =>
                normalizeStudioBg3dSnapSettings({ ...prev, enabled: !prev.enabled }),
              )
            }
          >
            <Magnet size={13} aria-hidden />
            {snapSettings.enabled ? "스냅 켜짐" : "스냅 꺼짐"}
          </button>
        </div>
      </div>

      <div>
        <p className="text-xs font-semibold text-fg-3 [word-break:keep-all]">이동 축 고정</p>
        <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="이동 축 고정">
          {AXIS_LOCK_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`bg3d-axis-lock-${opt.id}`}
              aria-pressed={activeAxisLock === opt.id}
              className={cx(
                "min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all] pointer-coarse:min-h-11",
                focusOutline,
                activeAxisLock === opt.id
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised",
              )}
              onClick={() =>
                setSnapSettings((prev) =>
                  normalizeStudioBg3dSnapSettings({ ...prev, axisLock: opt.id }),
                )
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <details className="group rounded-lg border border-line/70 bg-panel/60">
        <summary
          className={cx(
            "flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden",
            focusOutline,
          )}
        >
          <span className="min-w-0 truncate tabular-nums [word-break:keep-all]">
            {studioBg3dSnapSettingsSummary(snapSettings)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-fg-3 [word-break:keep-all]">
            간격·축 설정
            <ChevronDown
              size={14}
              className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </span>
        </summary>

        <div className="space-y-2.5 border-t border-line/60 p-2.5">
          <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            화면 화살표 이동과 수치 입력에 모두 적용돼요.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-fg-3 [word-break:keep-all]">
              이동 간격
              <select
                className={cx(
                  "mt-1 min-h-9 w-full rounded-lg border border-line bg-panel px-2 text-xs font-semibold tabular-nums text-fg pointer-coarse:min-h-11",
                  focusOutline,
                )}
                value={snapSettings.translateStep}
                disabled={!snapSettings.enabled}
                onChange={(e) =>
                  setSnapSettings((prev) =>
                    normalizeStudioBg3dSnapSettings({
                      ...prev,
                      translateStep: Number(e.target.value),
                    }),
                  )
                }
              >
                {STUDIO_BG3D_TRANSLATE_STEP_OPTIONS.map((step) => (
                  <option key={step} value={step}>
                    {step}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-fg-3 [word-break:keep-all]">
              회전 간격
              <select
                className={cx(
                  "mt-1 min-h-9 w-full rounded-lg border border-line bg-panel px-2 text-xs font-semibold tabular-nums text-fg pointer-coarse:min-h-11",
                  focusOutline,
                )}
                value={snapSettings.rotateStepDegrees}
                disabled={!snapSettings.enabled}
                onChange={(e) =>
                  setSnapSettings((prev) =>
                    normalizeStudioBg3dSnapSettings({
                      ...prev,
                      rotateStepDegrees: Number(e.target.value),
                    }),
                  )
                }
              >
                {STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG.map((step) => (
                  <option key={step} value={step}>
                    {step}°
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="스냅 적용 축">
            {SNAP_AXIS_OPTIONS.map((axis) => (
              <button
                key={axis.id}
                type="button"
                disabled={!snapSettings.enabled}
                aria-pressed={snapSettings.translateAxes === axis.id}
                className={cx(
                  "min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-45 [word-break:keep-all] pointer-coarse:min-h-11",
                  focusOutline,
                  snapSettings.translateAxes === axis.id
                    ? "border-accent/55 bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:bg-raised",
                )}
                onClick={() =>
                  setSnapSettings((prev) =>
                    normalizeStudioBg3dSnapSettings({ ...prev, translateAxes: axis.id }),
                  )
                }
              >
                {axis.label}
              </button>
            ))}
          </div>
        </div>
      </details>

      {selectedGlbDiagnostics?.hasWarning ? (
        <div
          data-testid="bg3d-selected-glb-diagnostics"
          className="space-y-1.5 rounded-lg border border-warn/45 bg-warn/10 p-2.5 text-xs leading-snug text-fg"
        >
          <div className="flex items-start gap-1.5">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-fg [word-break:keep-all]">{selectedGlbDiagnostics.headlineKo}</p>
              <p className="mt-0.5 text-fg-2 [word-break:keep-all]">{selectedGlbDiagnostics.guidanceKo}</p>
            </div>
          </div>
          {selectedGlbDiagnostics.axisAnomaly === "z-up-suspected" &&
          onStandUpAndGroundSelectedModel ? (
            <button
              type="button"
              data-testid="bg3d-glb-zup-fix-btn"
              disabled={selectedIsLocked}
              className={cx(
                "inline-flex min-h-9 items-center gap-1 rounded-md border border-accent/55 bg-accent px-2.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-45 [word-break:keep-all] pointer-coarse:min-h-11",
                focusOutline,
              )}
              onClick={onStandUpAndGroundSelectedModel}
            >
              눕혀진 모델 세우기 · 바닥 맞춤
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
