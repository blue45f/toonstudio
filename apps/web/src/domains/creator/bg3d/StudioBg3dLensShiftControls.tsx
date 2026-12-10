// 렌즈 시프트(가로·세로) 직접 조절 + 2점 투시 자동 보정 — "렌즈 · 투영" 구역의 한 묶음.
//
// 시프트는 카메라 위치·회전을 그대로 둔 채 프레임만 옮기는 값이다(문서 camera.lensShift, 프레임 한 변의
// 비율, ±2). 예전에는 2점 투시 버튼이 세로 값 하나만 계산해 넣었고 가로 값과 직접 조절은 없었다.
// 이 컴포넌트는 두 축을 슬라이더로 드러내고, 값 변경은 다른 렌즈 슬라이더와 같은 미리보기 → 제스처
// 종료 시 한 번 커밋(실행 취소 한 단계) 경로를 따른다. 상태는 모두 부모가 소유한다(무상태).
import { RotateCcw } from "lucide-react";

import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LtRangeControl } from "./studio-bg3d-control-fields";
import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import { StudioBg3dPerspectiveSyncControl } from "./StudioBg3dPerspectiveSyncControl";
import type {
  StudioBg3dCameraPerspectiveInput,
  StudioBg3dCameraPerspectiveSyncPayload,
} from "./studio-bg3d-perspective-sync";
import {
  STUDIO_BG3D_LENS_SHIFT_LIMIT,
  formatStudioBg3dLensShiftValue,
  isStudioBg3dLensShiftNeutral,
  readStudioBg3dLensShift,
  withStudioBg3dLensShiftAxis,
  type StudioBg3dLensShift,
  type StudioBg3dLensShiftAxis,
} from "./studio-bg3d-lens";
import { STUDIO_BG3D_LENS_SHIFT_SIGN_HELP, STUDIO_BG3D_LENS_SHIFT_USAGE_HELP } from "./studio-bg3d-lens-shift-help";

const COPY_SCOPE = "domains.creator.bg3d.StudioBg3dLensShiftControls";

function copy(source: string): string {
  return translateCurrentStaticSourceText(COPY_SCOPE, "ko", source);
}

export interface StudioBg3dLensShiftControlsProps {
  /** 문서 카메라의 시프트. 없으면 [0, 0] 으로 본다. */
  readonly lensShift: StudioBg3dLensShift | undefined;
  /** 캡처·복원·정사영 등으로 조작을 막아야 하는 상태. */
  readonly disabled: boolean;
  readonly twoPointPerspectiveActive: boolean;
  /** 슬라이더를 움직이는 동안 한 축을 바꾼 [가로, 세로] 전체 값으로 호출된다. */
  readonly onPreviewShift: (shift: StudioBg3dLensShift) => void;
  /** 포인터·키보드·포커스 이탈로 한 번의 조절이 끝났다(부모가 실행 취소 단계를 확정한다). */
  readonly onFinishShift: () => void;
  readonly onResetShift: () => void;
  readonly onApplyTwoPointPerspective: () => void;
  readonly camera?: StudioBg3dCameraPerspectiveInput | null;
  readonly exportAspectRatio?: number | null;
  readonly onSyncCameraTo2dPerspective?: (sync: StudioBg3dCameraPerspectiveSyncPayload) => void;
}

export function StudioBg3dLensShiftControls({
  lensShift,
  disabled,
  twoPointPerspectiveActive,
  onPreviewShift,
  onFinishShift,
  onResetShift,
  onApplyTwoPointPerspective,
  camera,
  exportAspectRatio,
  onSyncCameraTo2dPerspective,
}: StudioBg3dLensShiftControlsProps) {
  const bt = useBilingual("bg3d-perspective-lock");
  const shift = readStudioBg3dLensShift({ lensShift });
  const preview = (axis: StudioBg3dLensShiftAxis, value: number) => {
    onPreviewShift(withStudioBg3dLensShiftAxis(shift, axis, value));
  };

  return (
    <div
      role="group"
      aria-label={copy("렌즈 시프트")}
      className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-2 [word-break:keep-all]"
    >
      <div className="mb-2 flex items-center gap-2.5 rounded-lg border border-line/70 bg-panel/70 px-2.5 py-1.5">
        <svg viewBox="0 0 84 34" fill="none" aria-hidden="true" className="h-8 w-20 shrink-0 text-fg">
          <rect x="1" y="1" width="38" height="32" rx="3" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.24" strokeWidth="1" />
          <polygon points="10,29 14,7 26,7 30,29" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.2" fill="currentColor" fillOpacity="0.08" />
          <path d="M40 17h4m-1.5-2 1.8 2-1.8 2" stroke="var(--color-accent)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="45" y="1" width="38" height="32" rx="3" fill={twoPointPerspectiveActive || Math.abs(shift[1]) >= 0.02 ? "var(--color-accent)" : "currentColor"} fillOpacity={twoPointPerspectiveActive || Math.abs(shift[1]) >= 0.02 ? "0.1" : "0.04"} stroke={twoPointPerspectiveActive || Math.abs(shift[1]) >= 0.02 ? "var(--color-accent)" : "currentColor"} strokeOpacity={twoPointPerspectiveActive || Math.abs(shift[1]) >= 0.02 ? "0.8" : "0.24"} strokeWidth="1.2" />
          <rect x="55" y="7" width="18" height="22" stroke="var(--color-accent)" strokeWidth="1.4" fill="var(--color-accent)" fillOpacity="0.16" />
        </svg>
        <p className="text-[11px] leading-snug text-fg-3">
          {copy("카메라는 그대로 둔 채 화면 틀만 밀어 건물 세로선이 안쪽으로 쓰러지지 않게 바로 세워요.")}
        </p>
      </div>
      <LtRangeControl
        id="bg3d-lens-shift-x"
        label={copy("가로 시프트")}
        min={-STUDIO_BG3D_LENS_SHIFT_LIMIT}
        max={STUDIO_BG3D_LENS_SHIFT_LIMIT}
        step={0.01}
        value={shift[0]}
        valueText={formatStudioBg3dLensShiftValue(shift[0])}
        disabled={disabled}
        onChange={(value) => preview("x", value)}
        onChangeEnd={onFinishShift}
      />
      <LtRangeControl
        id="bg3d-lens-shift-y"
        label={copy("세로 시프트")}
        min={-STUDIO_BG3D_LENS_SHIFT_LIMIT}
        max={STUDIO_BG3D_LENS_SHIFT_LIMIT}
        step={0.01}
        value={shift[1]}
        valueText={formatStudioBg3dLensShiftValue(shift[1])}
        disabled={disabled}
        onChange={(value) => preview("y", value)}
        onChangeEnd={onFinishShift}
      />
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <button
          type="button"
          aria-pressed={twoPointPerspectiveActive}
          disabled={disabled}
          className={cx(
            STUDIO_BG3D_CONTROL_BUTTON,
            "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            twoPointPerspectiveActive && "border-accent/60 bg-accent-soft text-accent",
          )}
          onClick={onApplyTwoPointPerspective}
        >
          {bt("2점 투시 잠금", "Lock two-point perspective")}
        </button>
        <button
          type="button"
          disabled={disabled || isStudioBg3dLensShiftNeutral(shift)}
          className={cx(
            STUDIO_BG3D_CONTROL_BUTTON,
            "border-line bg-panel px-3 text-fg-2 hover:bg-raised hover:text-fg",
          )}
          onClick={onResetShift}
        >
          <RotateCcw size={14} aria-hidden />
          {copy("시프트 초기화")}
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-2">{bt("켜 두면 이동·수평 회전·줌 뒤에도 수직선을 유지하며 컷에 저장돼요. 다시 누르면 잠금을 풉니다. 더치 앵글이나 정수직 시점은 먼저 잠금을 해제해 주세요.", "Keeps vertical lines upright while moving, orbiting horizontally or zooming and saves the lock with each shot. Press again to unlock before using roll or a vertical view.")}</p>
      <p className="mt-2 text-xs leading-relaxed text-fg-3">
        {copy(STUDIO_BG3D_LENS_SHIFT_SIGN_HELP)}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        {copy(STUDIO_BG3D_LENS_SHIFT_USAGE_HELP)}
      </p>
      {camera ? (
        <StudioBg3dPerspectiveSyncControl
          camera={camera}
          exportAspectRatio={exportAspectRatio}
          disabled={disabled}
          onSyncCameraTo2dPerspective={onSyncCameraTo2dPerspective}
        />
      ) : null}
    </div>
  );
}
