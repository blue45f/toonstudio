import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames } from "./studio-bg3d-editor-ui";
import { STUDIO_BG3D_ENGINE_PREFERENCE_LABELS, STUDIO_BG3D_ENGINE_PREFERENCES } from "./studio-bg3d-engine-selection";

import type { StudioBg3dEnginePreference } from "./studio-bg3d-engine-selection";

/**
 * The blocked viewport offers the same explicit choices as the engine panel; never auto-switch.
 * When WebGPU is blocked, offer WebGL2 first unless its independent probe rejected it.
 * Then prioritise returning to 2D. The user still chooses; nothing launches on mount.
 */
export function StudioBg3dEngineRecoveryActions({
  preference,
  webgl2Supported = true,
  onPreferenceChange,
  onReopenLowQuality,
  onReturnTo2d,
  testIdPrefix = "studio-bg3d-recovery",
}: {
  readonly preference: StudioBg3dEnginePreference;
  readonly webgl2Supported?: boolean;
  readonly onPreferenceChange: (preference: StudioBg3dEnginePreference) => void;
  readonly onReopenLowQuality?: () => void;
  readonly onReturnTo2d?: () => void;
  readonly testIdPrefix?: string;
}) {
  const recommendWebgl2 = preference === "webgpu" && webgl2Supported;
  const prefer2d = preference === "webgpu" && !webgl2Supported;
  const first = recommendWebgl2 ? "webgl2" : preference;
  const ordered = [first, ...STUDIO_BG3D_ENGINE_PREFERENCES.filter((engine) => engine !== first)]
    .filter((engine) => engine !== "webgl2" || preference === "webgl2" || webgl2Supported);
  const defaultPrefix = testIdPrefix === "studio-bg3d-recovery";
  const returnTo2d = onReturnTo2d ? (
    <button
      type="button"
      data-testid={defaultPrefix ? "bg3d-engine-return-2d" : `${testIdPrefix}-return-2d`}
      data-studio-bg3d-recovery-recommended={prefer2d ? "true" : undefined}
      className={studioBg3dClassNames(
        STUDIO_BG3D_CONTROL_BUTTON,
        "min-h-11 min-w-11 px-4",
        prefer2d
          ? "border-accent bg-accent font-semibold text-on-accent hover:bg-accent-2"
          : "border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised",
      )}
      onClick={onReturnTo2d}
    >
      2D 원고로 복귀
    </button>
  ) : null;
  return (
    <div role="group" aria-label="사용할 3D 엔진 직접 선택" className="mt-3 flex max-w-full flex-wrap justify-center gap-2">
      {prefer2d && returnTo2d}
      {ordered.map((engine) => {
        const isCurrent = engine === preference;
        const continueWithWebgl = engine === "webgl2" && recommendWebgl2;
        return (
          <button
            key={engine}
            type="button"
            data-testid={`${testIdPrefix}-${engine}`}
            data-studio-bg3d-recovery-recommended={continueWithWebgl ? "true" : undefined}
            className={studioBg3dClassNames(
              STUDIO_BG3D_CONTROL_BUTTON,
              "min-h-11 min-w-11 border-line px-4",
              continueWithWebgl
                ? "border-accent bg-accent font-semibold text-on-accent hover:bg-accent-2"
                : "bg-panel text-fg hover:border-accent/60 hover:bg-raised",
            )}
            onClick={() => onPreferenceChange(engine)}
          >
            {continueWithWebgl
              ? "WebGL2로 계속"
              : `${STUDIO_BG3D_ENGINE_PREFERENCE_LABELS[engine]}${isCurrent ? " 다시 시도" : " 선택"}`}
          </button>
        );
      })}
      {onReopenLowQuality ? (
        <button
          type="button"
          data-testid={defaultPrefix ? "bg3d-engine-reopen-low-quality" : `${testIdPrefix}-low-quality`}
          className={studioBg3dClassNames(
            STUDIO_BG3D_CONTROL_BUTTON,
            "min-h-11 min-w-11 border-line bg-panel px-4 text-fg hover:border-accent/60 hover:bg-raised",
          )}
          onClick={onReopenLowQuality}
        >
          품질 낮춰 다시 열기
        </button>
      ) : null}
      {!prefer2d && returnTo2d}
    </div>
  );
}
